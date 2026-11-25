import { Collection, Db, MongoClient, ObjectId } from "mongodb";

export interface Appointment {
  _id?: ObjectId;
  businessId: string;
  professional: string;
  customer: { name: string; phone: string };
  service: string;
  startsAt: Date;
  endsAt: Date;
  status: "booked" | "cancelled";
  createdAt: Date;
}

export function appointments(db: Db): Collection<Appointment> {
  return db.collection<Appointment>("appointments");
}

/**
 * Índices de la colección.
 * - El índice único parcial es la garantía real contra turnos duplicados:
 *   dos reservas simultáneas para el mismo profesional y horario no pueden
 *   quedar ambas en estado "booked", aunque la app no llegue a detectarlo.
 * - El índice compuesto cubre la consulta de agenda por negocio y fecha.
 */
export async function ensureIndexes(db: Db): Promise<void> {
  const col = appointments(db);
  await col.createIndex(
    { businessId: 1, professional: 1, startsAt: 1 },
    { unique: true, partialFilterExpression: { status: "booked" }, name: "uniq_slot_booked" },
  );
  await col.createIndex({ businessId: 1, startsAt: 1 }, { name: "agenda_by_business" });
}

export async function connect(uri: string, dbName: string): Promise<{ client: MongoClient; db: Db }> {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  await ensureIndexes(db);
  return { client, db };
}
