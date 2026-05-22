const countdown = document.querySelector("#countdown");
const opensAt = new Date(countdown.dataset.opens).getTime();

function tick() {
  const remaining = opensAt - Date.now();
  if (Number.isNaN(opensAt) || remaining <= 0) {
    countdown.textContent = "Exam is open";
    return;
  }
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  countdown.textContent = `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

setInterval(tick, 1000);
tick();

document.querySelector("#unlockExam").addEventListener("click", async (event) => {
  const code = event.currentTarget.dataset.code;
  if (Date.now() < opensAt) return alert("Countdown has not ended yet.");
  if (document.querySelector("#examCode").value !== code) return alert("Invalid authentication code.");
  document.querySelector("#examGate").classList.add("hidden");
  document.querySelector("#examRoom").classList.remove("hidden");
  await document.documentElement.requestFullscreen().catch(() => {});
});

document.addEventListener("fullscreenchange", () => {
  const roomOpen = !document.querySelector("#examRoom").classList.contains("hidden");
  if (roomOpen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
});

document.querySelector("#submitExam").addEventListener("click", async () => {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  alert("Test submitted.");
  location.href = "/";
});