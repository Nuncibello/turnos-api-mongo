import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { appointments, ensureIndexes } from "../src/db.js";

let mongod: MongoMemoryServer;
let client: MongoClient;
let app: ReturnType<typeof createApp>;

const turno = (over: Record<string, unknown> = {}) => ({
  professional: "ana",
  customer: { name: "Juan Pérez", phone: "2235550000" },
  service: "Corte",
  startsAt: "2026-12-01T13:00:00Z",
  endsAt: "2026-12-01T13:30:00Z",
  ...over,
});

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  client = await MongoClient.connect(mongod.getUri());
  const db = client.db("test");
  await ensureIndexes(db);
  app = createApp(db);
});

beforeEach(async () => {
  await appointments(client.db("test")).deleteMany({});
});

afterAll(async () => {
  await client.close();
  await mongod.stop();
});

describe("turnos", () => {
  it("crea un turno", async () => {
    const res = await request(app).post("/businesses/b1/appointments").send(turno());
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("booked");
  });

  it("rechaza datos inválidos", async () => {
    const res = await request(app)
      .post("/businesses/b1/appointments")
      .send(turno({ endsAt: "2026-12-01T12:00:00Z" }));
    expect(res.status).toBe(400);
  });

  it("no permite turnos solapados para el mismo profesional", async () => {
    await request(app).post("/businesses/b1/appointments").send(turno());
    const res = await request(app)
      .post("/businesses/b1/appointments")
      .send(turno({ startsAt: "2026-12-01T13:15:00Z", endsAt: "2026-12-01T13:45:00Z" }));
    expect(res.status).toBe(409);
  });

  it("ante dos reservas simultáneas idénticas, solo una queda reservada", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(app).post("/businesses/b1/appointments").send(turno())),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
  });

  it("un negocio no ve ni cancela turnos de otro", async () => {
    const created = await request(app).post("/businesses/b1/appointments").send(turno());
    const list = await request(app)
      .get("/businesses/b2/appointments")
      .query({ from: "2026-12-01", to: "2026-12-02" });
    expect(list.body).toHaveLength(0);
    const cancel = await request(app).patch(`/businesses/b2/appointments/${created.body.id}/cancel`);
    expect(cancel.status).toBe(404);
  });

  it("al cancelar, el horario queda libre de nuevo", async () => {
    const created = await request(app).post("/businesses/b1/appointments").send(turno());
    await request(app).patch(`/businesses/b1/appointments/${created.body.id}/cancel`);
    const again = await request(app).post("/businesses/b1/appointments").send(turno());
    expect(again.status).toBe(201);
  });

  it("calcula estadísticas por profesional con aggregation", async () => {
    await request(app).post("/businesses/b1/appointments").send(turno());
    await request(app)
      .post("/businesses/b1/appointments")
      .send(turno({ startsAt: "2026-12-01T14:00:00Z", endsAt: "2026-12-01T15:00:00Z" }));
    const c = await request(app)
      .post("/businesses/b1/appointments")
      .send(turno({ professional: "luis" }));
    await request(app).patch(`/businesses/b1/appointments/${c.body.id}/cancel`);

    const res = await request(app)
      .get("/businesses/b1/stats/by-professional")
      .query({ from: "2026-12-01", to: "2026-12-02" });
    expect(res.body).toEqual([
      { professional: "ana", booked: 2, cancelled: 0, bookedMinutes: 90 },
      { professional: "luis", booked: 0, cancelled: 1, bookedMinutes: 0 },
    ]);
  });
});
