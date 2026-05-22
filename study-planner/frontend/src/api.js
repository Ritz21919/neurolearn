// src/api.js
const API_BASE = import.meta.env.VITE_API_BASE ?? "";

export async function generateTimetable(maxHours, examDate) {
  const response = await fetch(`${API_BASE}/generate_timetable`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ max_hours: maxHours, exam_date: examDate }),
  });
  const data = await response.json();
  return data.timetable;
}
