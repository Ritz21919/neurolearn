import { generateTimetable } from "./api.js";

document.getElementById("generateBtn").addEventListener("click", async () => {
  const timetable = await generateTimetable(20, "2026-06-10");
  console.log(timetable);
});
