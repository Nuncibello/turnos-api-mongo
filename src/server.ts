import { createApp } from "./app.js";
import { connect } from "./db.js";

const uri = process.env.MONGODB_URI ?? "mongodb://localhost:27017";
const port = Number(process.env.PORT ?? 3000);

const { db } = await connect(uri, process.env.MONGODB_DB ?? "turnos");
createApp(db).listen(port, () => console.log(`API de turnos escuchando en :${port}`));
