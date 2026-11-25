# turnos-api-mongo

API REST de turnos para negocios de servicios, hecha con **Node.js, TypeScript, Express y MongoDB**.
Es un proyecto chico de práctica: el mismo dominio que resuelvo en producción con PostgreSQL
(agenda por profesional, sin turnos duplicados, datos separados por negocio), modelado esta vez con documentos.

## Qué muestra

- **Modelado de documentos**: el cliente va embebido en el turno, porque siempre se lee junto con él.
- **Índice único parcial** (`uniq_slot_booked`): dos reservas simultáneas para el mismo profesional y horario
  no pueden quedar ambas reservadas. La garantía está en la base, no solo en el código.
- **Índice compuesto** para la consulta de agenda por negocio y fecha.
- **Aggregation pipeline** (`$match`, `$group`, `$cond`, `$dateDiff`) para el reporte por profesional.
- **Separación por negocio**: el `businessId` entra en todas las consultas; un negocio no ve ni cancela turnos de otro.
- Validación de entrada con zod, pruebas de integración con Vitest y Supertest contra un MongoDB real en memoria, y CI con GitHub Actions.

## Endpoints

| Método | Ruta | Qué hace |
| --- | --- | --- |
| POST | `/businesses/:businessId/appointments` | Crea un turno (409 si se pisa con otro) |
| GET | `/businesses/:businessId/appointments?from=&to=&professional=` | Agenda por rango de fechas |
| PATCH | `/businesses/:businessId/appointments/:id/cancel` | Cancela un turno y libera el horario |
| GET | `/businesses/:businessId/stats/by-professional?from=&to=` | Turnos y minutos reservados por profesional |

## Cómo correrlo

```bash
docker compose up --build      # API en http://localhost:3000 con MongoDB 7
```

O en desarrollo, con un MongoDB local:

```bash
npm install
npm run dev
```

## Pruebas

```bash
npm test
```

Las pruebas levantan un MongoDB en memoria, así que no hace falta tener uno instalado. Cubren:
creación, validación, solapamiento, reservas simultáneas, separación entre negocios, cancelación y el reporte.

## Decisiones

- **Driver oficial de MongoDB en lugar de Mongoose**: para un modelo de una sola colección prefiero ver las consultas
  y los índices tal como llegan a la base.
- **Dos defensas contra turnos duplicados**: una consulta de solapamiento (cubre turnos de distinta duración) y el
  índice único (cubre la carrera entre dos pedidos idénticos). Dos turnos distintos que se solapan y llegan a la vez
  necesitarían una transacción; está fuera del alcance de este ejemplo.
