/** Read-only migration plan. Originals, signatures and audit records are never modified. */
export function planInspectionSlots(inspections, templates) {
  const forms = new Map(templates.map((t) => [t.id, t.data]));
  const groups = new Map(),
    errors = [];
  for (const row of inspections) {
    const d = row.data,
      t = forms.get(d.templateVersionId);
    if (d.inspectionKind === "reinspection") continue;
    const family = t?.formFamily || "routine";
    if (
      !t ||
      t.machineId !== d.machineId ||
      !/^[a-z0-9-]{1,80}$/.test(family) ||
      !["daily", "weekly", "monthly", "yearly"].includes(t.frequency) ||
      !/^20\d{2}-\d{2}-\d{2}$/.test(d.date) ||
      Number.isNaN(Date.parse(d.date)) ||
      new Date(d.date).toISOString().slice(0, 10) !== d.date
    ) {
      errors.push({
        inspectionId: row.id,
        message: "Missing template or invalid immutable identity/date",
      });
      continue;
    }
    const key = `${d.machineId}__${family}__${t.frequency}__${d.date}`;
    const group = groups.get(key) || {
      id: key,
      machineId: d.machineId,
      formFamily: family,
      frequency: t.frequency,
      date: d.date,
      rows: [],
    };
    group.rows.push(row);
    groups.set(key, group);
  }
  const slots = [],
    conflicts = [];
  for (const g of groups.values()) {
    const { rows, ...identity } = g;
    if (rows.length > 1)
      conflicts.push({
        slotId: g.id,
        inspectionIds: rows.map((r) => r.id),
        statuses: rows.map((r) => r.data.status),
      });
    slots.push({
      ...identity,
      inspectionId: rows.length === 1 ? rows[0].id : "",
      status: rows.length === 1 ? rows[0].data.status : "Conflict",
      revision: rows.length === 1 ? rows[0].data.revision : -1,
    });
  }
  return { slots, conflicts, errors, inspectionCount: inspections.length };
}
