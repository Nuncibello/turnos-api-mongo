import express, { NextFunction, Request, Response } from "express";
import { Db, MongoServerError, ObjectId } from "mongodb";
import { z } from "zod";
import { appointments } from "./db.js";

const createSchema = z
  .object({
    professional: z.string().min(1),
    customer: z.object({ name: z.string().min(1), phone: z.string().min(6) }),
    service: z.string().min(1),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
  })
  .refine((v) => v.endsAt > v.startsAt, { message: "endsAt debe ser posterior a startsAt" });

const listSchema = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  professional: z.string().optional(),
});

export function createApp(db: Db) {
  const app = express();
  app.use(express.json());
  const col = appointments(db);

  // Cada negocio ve solo sus turnos: el businessId sale de la ruta y entra en TODAS las consultas.
  const router = express.Router({ mergeParams: true });

  router.post("/appointments", async (req: Request, res: Response) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
    const businessId = String(req.params.businessId);
    const data = parsed.data;

    // Chequeo de solapamiento (turnos de distinta duración que se pisan).
    const overlap = await col.findOne({
      businessId,
      professional: data.professional,
      status: "booked",
      startsAt: { $lt: data.endsAt },
      endsAt: { $gt: data.startsAt },
    });
    if (overlap) return res.status(409).json({ error: "El profesional ya tiene un turno en ese horario" });

    try {
      const doc = { ...data, businessId, status: "booked" as const, createdAt: new Date() };
      const { insertedId } = await col.insertOne(doc);
      return res.status(201).json({ id: insertedId, ...doc });
    } catch (err) {
      // Carrera entre dos reservas idénticas: la frena el índice único.
      if (err instanceof MongoServerError && err.code === 11000) {
        return res.status(409).json({ error: "El profesional ya tiene un turno en ese horario" });
      }
      throw err;
    }
  });

  router.get("/appointments", async (req: Request, res: Response) => {
    const parsed = listSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
    const { from, to, professional } = parsed.data;
    const items = await col
      .find({
        businessId: String(req.params.businessId),
        startsAt: { $gte: from, $lt: to },
        ...(professional ? { professional } : {}),
      })
      .sort({ startsAt: 1 })
      .limit(500)
      .toArray();
    res.json(items);
  });

  router.patch("/appointments/:id/cancel", async (req: Request, res: Response) => {
    const id = String(req.params.id);
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: "id inválido" });
    const result = await col.findOneAndUpdate(
      { _id: new ObjectId(id), businessId: String(req.params.businessId), status: "booked" },
      { $set: { status: "cancelled" } },
      { returnDocument: "after" },
    );
    if (!result) return res.status(404).json({ error: "Turno no encontrado" });
    res.json(result);
  });

  // Reporte con aggregation pipeline: turnos y minutos reservados por profesional.
  router.get("/stats/by-professional", async (req: Request, res: Response) => {
    const parsed = listSchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues });
    const { from, to } = parsed.data;
    const stats = await col
      .aggregate([
        { $match: { businessId: String(req.params.businessId), startsAt: { $gte: from, $lt: to } } },
        {
          $group: {
            _id: "$professional",
            booked: { $sum: { $cond: [{ $eq: ["$status", "booked"] }, 1, 0] } },
            cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } },
            bookedMinutes: {
              $sum: {
                $cond: [
                  { $eq: ["$status", "booked"] },
                  { $dateDiff: { startDate: "$startsAt", endDate: "$endsAt", unit: "minute" } },
                  0,
                ],
              },
            },
          },
        },
        { $project: { _id: 0, professional: "$_id", booked: 1, cancelled: 1, bookedMinutes: 1 } },
        { $sort: { booked: -1, professional: 1 } },
      ])
      .toArray();
    res.json(stats);
  });

  app.use("/businesses/:businessId", router);
  app.get("/health", (_req, res) => res.json({ ok: true }));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: "Error interno" });
  });

  return app;
}
