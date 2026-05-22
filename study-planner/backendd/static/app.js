const subjects = [];
let timetable = [];
let activeSlotId = null;
let timerId = null;
let secondsLeft = 25 * 60;

const $ = (selector) => document.querySelector(selector);

const today = new Date().toISOString().slice(0, 10);
$("#startDate").value = today;
$("#examDate").value = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);

$("#startLearning").addEventListener("click", () => {
  $("#planner").classList.remove("hidden");
  $("#planner").scrollIntoView({ behavior: "smooth" });
});

$("#addSubject").addEventListener("click", () => {
  const name = $("#subjectName").value.trim();
  const topics = $("#topicNames").value.split(",").map((topic) => topic.trim()).filter(Boolean);
  if (!name || topics.length === 0) return;
  subjects.push({ name, topics });
  $("#subjectName").value = "";
  $("#topicNames").value = "";
  renderSubjects();
});

function renderSubjects() {
  $("#subjectList").innerHTML = subjects.map((subject) => `
    <div class="list-item">
      <div><strong>${subject.name}</strong><br><span class="muted">${subject.topics.join(", ")}</span></div>
      <span>${subject.topics.length} topics</span>
    </div>
  `).join("");
}

$("#plannerForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (subjects.length === 0) return alert("Add at least one subject.");
  const response = await fetch("/api/timetable", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subjects,
      maxHours: $("#maxHours").value,
      startDate: $("#startDate").value,
      examDate: $("#examDate").value,
    }),
  });
  timetable = await response.json();
  renderTimetable();
});

function renderTimetable() {
  $("#timetableBody").innerHTML = timetable.map((slot) => `
    <tr data-id="${slot.id}">
      <td><input type="checkbox" ${slot.done ? "checked" : ""} onchange="markDone('${slot.id}', this.checked)"></td>
      <td><input type="date" value="${slot.date}" onchange="editSlot('${slot.id}', 'date', this.value)"></td>
      <td><input type="time" value="${slot.time}" onchange="editSlot('${slot.id}', 'time', this.value)"></td>
      <td>${slot.type}</td>
      <td>${slot.subject}</td>
      <td><button type="button" onclick="selectSlot('${slot.id}')">${slot.topic}</button></td>
      <td><button type="button" onclick="openQuiz('${slot.topic.replaceAll("'", "\\'")}')">Quiz</button></td>
    </tr>
  `).join("");
}

async function editSlot(id, key, value) {
  const slot = timetable.find((item) => item.id === id);
  slot[key] = value;
  await fetch("/api/timetable", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, [key]: value }),
  });
}

async function markDone(id, done) {
  const slot = timetable.find((item) => item.id === id);
  slot.done = done;
  const response = await fetch("/api/timetable", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, done }),
  });
  const payload = await response.json();
  renderProgress(payload.progress);
}

function selectSlot(id) {
  activeSlotId = id;
  const slot = timetable.find((item) => item.id === id);
  $("#activeTopic").textContent = `${slot.subject}: ${slot.topic}`;
}

$("#confirmPlan").addEventListener("click", () => {
  alert("Timetable confirmed. Press Start studying when you are ready.");
});

$("#startPomodoro").addEventListener("click", () => {
  if (!activeSlotId && timetable.length) selectSlot(timetable[0].id);
  clearInterval(timerId);
  timerId = setInterval(() => {
    secondsLeft -= 1;
    renderTimer();
    if (secondsLeft <= 0) {
      clearInterval(timerId);
      if (activeSlotId) markDone(activeSlotId, true);
      alert("Pomodoro complete. Progress recorded.");
    }
  }, 1000);
});

$("#resetPomodoro").addEventListener("click", () => {
  clearInterval(timerId);
  secondsLeft = 25 * 60;
  renderTimer();
});

function renderTimer() {
  const minutes = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const seconds = String(secondsLeft % 60).padStart(2, "0");
  $("#timer").textContent = `${minutes}:${seconds}`;
}

function renderProgress(progress) {
  $("#completedCount").textContent = progress.length;
  $("#progressLog").innerHTML = progress.map((item) => `
    <div class="list-item">
      <div><strong>${item.subject}</strong><br><span class="muted">${item.topic}</span></div>
      <span>${item.completedAt}</span>
    </div>
  `).join("");
  renderTimetable();
}

async function openQuiz(topic) {
  $("#quizSection").classList.remove("hidden");
  $("#quizTitle").textContent = `${topic} quiz`;
  const response = await fetch("/api/quiz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic }),
  });
  const questions = await response.json();
  $("#quizForm").dataset.topic = topic;
  $("#quizForm").innerHTML = questions.map((question) => `
    <div class="question">
      <strong>${question.question}</strong>
      ${question.options.map((option) => `
        <label class="option"><input type="radio" name="${question.id}" value="${option}">${option}</label>
      `).join("")}
    </div>
  `).join("") + `<button class="primary">Submit quiz</button>`;
  $("#quizResult").innerHTML = "";
  $("#quizSection").scrollIntoView({ behavior: "smooth" });
}

$("#quizForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const topic = event.currentTarget.dataset.topic;
  const answers = {};
  new FormData(event.currentTarget).forEach((value, key) => answers[key] = value);
  const response = await fetch("/api/quiz/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic, answers }),
  });
  const result = await response.json();
  $("#quizResult").innerHTML = result.map((item) => `
    <div class="question ${item.correct ? "correct" : "wrong"}">
      <strong>${item.question}</strong>
      <p>Your answer: ${item.chosen || "Not answered"} | Correct: ${item.answer}</p>
      ${item.correct ? "" : `<button type="button" onclick="this.nextElementSibling.classList.toggle('hidden')">Explain</button><p class="hidden">${item.explanation}</p>`}
    </div>
  `).join("");
});

$("#testForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const response = await fetch("/api/tests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: $("#testTitle").value,
      opensAt: $("#opensAt").value,
      code: $("#authCode").value,
      questions: $("#testQuestions").value,
    }),
  });
  const payload = await response.json();
  renderTests(payload.tests);
});

function renderTests(tests) {
  $("#testList").innerHTML = tests.map((test) => `
    <div class="list-item">
      <div><strong>${test.title}</strong><br><span class="muted">Opens ${test.opensAt} | Code ${test.code}</span></div>
      <a href="/exam/${test.id}">Open exam gate</a>
    </div>
  `).join("");
}

$("#makeCertificate").addEventListener("click", async () => {
  const course = subjects.map((subject) => subject.name).join(", ") || "Study Plan";
  const response = await fetch("/api/certificate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ student: "Hackathon Student", course }),
  });
  const certificate = await response.json();
  $("#certificate").classList.remove("hidden");
  $("#certificate").innerHTML = `
    <p class="eyebrow">Course completion certificate</p>
    <h2>${certificate.student}</h2>
    <p>has completed ${certificate.course}</p>
    <strong>${certificate.issued}</strong>
    <p class="muted">Stellar transaction: ${certificate.stellarTx}</p>
  `;
});

document.getElementById("completeBtn").addEventListener("click", async () => {
  const response = await fetch("http://127.0.0.1:5000/complete_course", {
    method: "POST"
  });
  const data = await response.json();
  document.getElementById("streak").innerText = `Streak: ${data.streak}`;
  document.getElementById("badges").innerText = `Badges: ${data.badges.join(", ")}`;
});

