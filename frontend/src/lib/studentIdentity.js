export function normalizeStudentId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

export function makeStudentSelection(student) {
  return {
    id: normalizeStudentId(student?.id),
    name: String(student?.name ?? '').trim(),
  };
}

export function selectedStudentById(students, studentId) {
  const id = normalizeStudentId(studentId);
  if (!id) return null;
  return (students || []).find((student) => normalizeStudentId(student?.id) === id) ?? null;
}

export function sameStudent(left, right) {
  const leftId = normalizeStudentId(left?.id);
  const rightId = normalizeStudentId(right?.id);
  return leftId > 0 && leftId === rightId;
}

