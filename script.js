// ===== 공통 요소 =====
const tabs = document.querySelectorAll(".tab");
const customPanel = document.getElementById("customPanel");
const pomodoroPanel = document.getElementById("pomodoroPanel");

const minutesInput = document.getElementById("minutes");
const secondsInput = document.getElementById("seconds");

const workMinutesInput = document.getElementById("workMinutes");
const breakMinutesInput = document.getElementById("breakMinutes");
const longBreakMinutesInput = document.getElementById("longBreakMinutes");
const pomodoroPhaseEl = document.getElementById("pomodoroPhase");
const pomodoroCyclesEl = document.getElementById("pomodoroCycles");

const timerDisplay = document.getElementById("timerDisplay");
const ringProgress = document.getElementById("ringProgress");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const resetBtn = document.getElementById("resetBtn");
const toast = document.getElementById("toast");

const CLOCK_CX = 130;
const CLOCK_CY = 130;
const WEDGE_RADIUS = 100;
const CYCLES_BEFORE_LONG_BREAK = 4;

function polarPoint(cx, cy, r, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.sin(rad), y: cy - r * Math.cos(rad) };
}

function wedgePathD(sweepDeg) {
  const sweep = Math.max(0.001, Math.min(359.999, sweepDeg));
  const start = polarPoint(CLOCK_CX, CLOCK_CY, WEDGE_RADIUS, 0);
  const end = polarPoint(CLOCK_CX, CLOCK_CY, WEDGE_RADIUS, sweep);
  const largeArc = sweep > 180 ? 1 : 0;
  return `M ${CLOCK_CX} ${CLOCK_CY} L ${start.x} ${start.y} A ${WEDGE_RADIUS} ${WEDGE_RADIUS} 0 ${largeArc} 1 ${end.x} ${end.y} Z`;
}

function buildClockFace() {
  const svgNS = "http://www.w3.org/2000/svg";
  const group = document.getElementById("clockFace");

  for (let i = 0; i < 60; i++) {
    const angle = i * 6;
    const isMajor = i % 5 === 0;
    const outerR = 100;
    const innerR = isMajor ? 86 : 92;
    const p1 = polarPoint(CLOCK_CX, CLOCK_CY, outerR, angle);
    const p2 = polarPoint(CLOCK_CX, CLOCK_CY, innerR, angle);

    const line = document.createElementNS(svgNS, "line");
    line.setAttribute("x1", p1.x);
    line.setAttribute("y1", p1.y);
    line.setAttribute("x2", p2.x);
    line.setAttribute("y2", p2.y);
    line.setAttribute("stroke", isMajor ? "#2b2b3a" : "#c7c9d6");
    line.setAttribute("stroke-width", isMajor ? 3 : 1.5);
    line.setAttribute("stroke-linecap", "round");
    group.appendChild(line);

    if (isMajor) {
      const numPos = polarPoint(CLOCK_CX, CLOCK_CY, 72, angle);
      const text = document.createElementNS(svgNS, "text");
      text.setAttribute("x", numPos.x);
      text.setAttribute("y", numPos.y);
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("dominant-baseline", "middle");
      text.setAttribute("font-size", "15");
      text.setAttribute("font-weight", "700");
      text.setAttribute("fill", "#2b2b3a");
      text.textContent = String(i);
      group.appendChild(text);
    }
  }
}

buildClockFace();

let mode = "custom"; // "custom" | "pomodoro"
let intervalId = null;
let totalSeconds = 10;
let remainingSeconds = 10;

let pomodoroPhase = "work"; // "work" | "break" | "longBreak"
let completedCycles = 0;

// ===== 토스트 & 알림음 =====
function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.remove("show"), 3000);
}

function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + 0.6);
  } catch (e) {
    /* 오디오 미지원 브라우저는 무시 */
  }
}

// ===== 탭 전환 =====
tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    if (tab.dataset.mode === mode) return;
    stopTimer();
    mode = tab.dataset.mode;
    tabs.forEach((t) => t.classList.toggle("active", t === tab));
    customPanel.classList.toggle("hidden", mode !== "custom");
    pomodoroPanel.classList.toggle("hidden", mode !== "pomodoro");

    if (mode === "pomodoro") {
      pomodoroPhase = "work";
      completedCycles = 0;
      document.documentElement.style.setProperty("--ring-color", "var(--focus)");
      updatePomodoroLabels();
      resetToPhaseDuration();
    } else {
      document.documentElement.style.setProperty("--ring-color", "var(--accent)");
      resetTimer();
    }
  });
});

function updatePomodoroLabels() {
  const labels = { work: "집중 시간", break: "짧은 휴식", longBreak: "긴 휴식" };
  pomodoroPhaseEl.textContent = labels[pomodoroPhase];
  pomodoroCyclesEl.textContent = `완료한 뽀모도로 ${completedCycles} / ${CYCLES_BEFORE_LONG_BREAK}`;

  const colorVar = pomodoroPhase === "work" ? "var(--focus)" : "var(--break)";
  document.documentElement.style.setProperty("--ring-color", colorVar);
}

function currentPhaseSeconds() {
  if (mode === "custom") {
    const m = parseInt(minutesInput.value, 10) || 0;
    const s = parseInt(secondsInput.value, 10) || 0;
    return m * 60 + s;
  }
  if (pomodoroPhase === "work") return (parseInt(workMinutesInput.value, 10) || 25) * 60;
  if (pomodoroPhase === "break") return (parseInt(breakMinutesInput.value, 10) || 5) * 60;
  return (parseInt(longBreakMinutesInput.value, 10) || 15) * 60;
}

function resetToPhaseDuration() {
  totalSeconds = currentPhaseSeconds();
  remainingSeconds = totalSeconds;
  updateDisplay();
}

// ===== 타이머 엔진 =====
function updateDisplay() {
  const m = Math.floor(remainingSeconds / 60);
  const s = remainingSeconds % 60;
  timerDisplay.textContent = `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;

  const ratio = totalSeconds > 0 ? remainingSeconds / totalSeconds : 0;
  ringProgress.setAttribute("d", wedgePathD(ratio * 360));
}

function startTimer() {
  if (intervalId) return;

  if (remainingSeconds <= 0) {
    resetToPhaseDuration();
  }
  if (totalSeconds <= 0) return;

  intervalId = setInterval(() => {
    remainingSeconds--;
    updateDisplay();
    if (remainingSeconds <= 0) {
      clearInterval(intervalId);
      intervalId = null;
      playBeep();
      handlePhaseComplete();
    }
  }, 1000);
}

function stopTimer() {
  clearInterval(intervalId);
  intervalId = null;
}

function resetTimer() {
  stopTimer();
  if (mode === "custom") {
    totalSeconds = currentPhaseSeconds();
    remainingSeconds = totalSeconds;
    updateDisplay();
  } else {
    resetToPhaseDuration();
  }
}

function handlePhaseComplete() {
  if (mode === "custom") {
    showToast("시간 종료!");
    return;
  }

  if (pomodoroPhase === "work") {
    completedCycles++;
    pomodoroPhase = completedCycles % CYCLES_BEFORE_LONG_BREAK === 0 ? "longBreak" : "break";
    showToast("집중 끝! 휴식을 시작하세요 ☕");
  } else {
    pomodoroPhase = "work";
    showToast("휴식 끝! 다시 집중해볼까요 🔥");
  }

  updatePomodoroLabels();
  resetToPhaseDuration();
  startTimer();
}

startBtn.addEventListener("click", startTimer);
stopBtn.addEventListener("click", stopTimer);
resetBtn.addEventListener("click", resetTimer);
minutesInput.addEventListener("change", () => mode === "custom" && resetTimer());
secondsInput.addEventListener("change", () => mode === "custom" && resetTimer());
[workMinutesInput, breakMinutesInput, longBreakMinutesInput].forEach((input) => {
  input.addEventListener("change", () => mode === "pomodoro" && resetTimer());
});

updateDisplay();

// ===== 할일목록 =====
const todoInput = document.getElementById("todoInput");
const addTodoBtn = document.getElementById("addTodoBtn");
const todoList = document.getElementById("todoList");
const todoMeta = document.getElementById("todoMeta");

const STORAGE_KEY = "todos";

function loadTodos() {
  const raw = localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : [];
}

function saveTodos(todos) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
}

function renderTodos() {
  const todos = loadTodos();
  todoList.innerHTML = "";

  todos.forEach((todo, index) => {
    const li = document.createElement("li");
    if (todo.completed) li.classList.add("completed");

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = todo.completed;
    checkbox.addEventListener("change", () => {
      const list = loadTodos();
      list[index].completed = checkbox.checked;
      saveTodos(list);
      renderTodos();
    });

    const span = document.createElement("span");
    span.textContent = todo.text;

    const deleteBtn = document.createElement("button");
    deleteBtn.textContent = "삭제";
    deleteBtn.addEventListener("click", () => {
      const list = loadTodos();
      list.splice(index, 1);
      saveTodos(list);
      renderTodos();
    });

    li.appendChild(checkbox);
    li.appendChild(span);
    li.appendChild(deleteBtn);
    todoList.appendChild(li);
  });

  const remaining = todos.filter((t) => !t.completed).length;
  todoMeta.textContent = `${remaining}개 남음`;
}

function addTodo() {
  const text = todoInput.value.trim();
  if (!text) return;

  const todos = loadTodos();
  todos.push({ text, completed: false });
  saveTodos(todos);
  todoInput.value = "";
  renderTodos();
}

addTodoBtn.addEventListener("click", addTodo);
todoInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addTodo();
});

renderTodos();
