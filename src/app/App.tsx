import { useState, useEffect, useRef } from "react";
import {
  Brain, Shield, Award, BookOpen, BarChart3, Lock, Zap,
  ChevronRight, Moon, Sun, Send, Upload, Clock, CheckCircle,
  TrendingUp, Users, FileText, Star, Target, Cpu, Database,
  Hash, Terminal, Fingerprint, Activity, Key, Eye,
  MessageSquare, Flame, GraduationCap, Settings, AlertTriangle,
  Play, Plus, Search, Menu, X, ArrowRight, Layers,
  Wifi, RefreshCw, ChevronDown, Network, Sparkles,
  LayoutDashboard, BookMarked, Calendar, Trash2, Zap as ZapIcon,
  TrendingDown, BookOpenCheck, Coffee, CheckCircle2,
  Pause, RotateCcw, Timer, SkipForward,
  Flag, ChevronLeft, ChevronRight, HelpCircle, BadgeCheck, Lightbulb,
  Video, LogOut, LogIn, ArrowUp, ArrowDown, Filter, Tag,
  AlertCircle,
} from "lucide-react";
import {
  AreaChart, Area, BarChart, Bar, RadarChart, Radar, Cell,
  PolarGrid, PolarAngleAxis, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, LineChart, Line,
} from "recharts";

type Page = "landing" | "dashboard" | "tutor" | "quiz" | "exam" | "certificate" | "admin" | "timetable" | "pomodoro" | "panic";

// ─── Gemini AI helpers ────────────────────────────────────────────────────────
const GEMINI_KEY = "AIzaSyBDbZ9200MQ_J7D769LzPEWvLvGhBq7a9A";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash";

async function geminiStream(
  prompt: string,
  onChunk: (text: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch(`${GEMINI_BASE}:streamGenerateContent?alt=sse&key=${GEMINI_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    signal,
  });
  if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      try {
        const d = JSON.parse(line.slice(6));
        const chunk = d.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        if (chunk) onChunk(chunk);
      } catch { /* skip malformed chunk */ }
    }
  }
}

async function geminiCall(prompt: string): Promise<string> {
  const res = await fetch(`${GEMINI_BASE}:generateContent?key=${GEMINI_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

async function geminiCallWithFile(prompt: string, fileBase64: string, mimeType: string): Promise<string> {
  const res = await fetch(`${GEMINI_BASE}:generateContent?key=${GEMINI_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inlineData: { mimeType, data: fileBase64 } },
          { text: prompt },
        ],
      }],
    }),
  });
  if (!res.ok) throw new Error(`Gemini error: ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
}

// ─── Timetable Wizard types & helpers ─────────────────────────────────────────
const genId = () => Math.random().toString(36).slice(2, 9);

const S_COLORS = [
  { dot: "bg-red-400",    text: "dark:text-red-300 text-red-600",       bg: "dark:bg-red-500/12 bg-red-50",        border: "dark:border-red-500/22 border-red-200",      accent: "#f87171" },
  { dot: "bg-cyan-400",   text: "dark:text-cyan-300 text-blue-600",     bg: "dark:bg-cyan-400/12 bg-blue-50",      border: "dark:border-cyan-400/20 border-blue-200",    accent: "#22d3ee" },
  { dot: "bg-purple-400", text: "dark:text-purple-300 text-purple-600", bg: "dark:bg-purple-500/12 bg-purple-50",  border: "dark:border-purple-500/22 border-purple-200",accent: "#c084fc" },
  { dot: "bg-yellow-400", text: "dark:text-yellow-300 text-yellow-600", bg: "dark:bg-yellow-500/12 bg-yellow-50",  border: "dark:border-yellow-500/22 border-yellow-200",accent: "#facc15" },
  { dot: "bg-green-400",  text: "dark:text-green-300 text-green-600",   bg: "dark:bg-green-500/12 bg-green-50",   border: "dark:border-green-500/22 border-green-200",  accent: "#4ade80" },
  { dot: "bg-orange-400", text: "dark:text-orange-300 text-orange-600", bg: "dark:bg-orange-500/12 bg-orange-50", border: "dark:border-orange-500/22 border-orange-200",accent: "#fb923c" },
] as const;

interface Subject2 { id: string; name: string; subtopics: { id: string; name: string }[]; colorIdx: number; }
interface AllocatedSt { id: string; name: string; hours: number; }
interface AllocatedSubject { id: string; name: string; colorIdx: number; subtopics: AllocatedSt[]; }
interface AllocatedPlan {
  subjects: AllocatedSubject[];
  totalHours: number; totalDays: number; maxHoursPerDay: number;
  startDate: string; examDate: string;
}
interface RevisionEntry { id: string; subject: string; daysLeft: number; }
interface DayTask { subjectId: string; subjectName: string; subtopicId: string; subtopicName: string; hours: number; colorIdx: number; }
interface ScheduledDay { dayNum: number; date: string; tasks: DayTask[]; totalHours: number; }
interface PomodoroRecord {
  id: string; subject: string; subtopic: string;
  completedAt: number; durationMins: number; sessionNum: number;
}

function daysBetween(a: string, b: string): number {
  return Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000));
}
function initialAllocate(subs: Subject2[], total: number): AllocatedSubject[] {
  const n = subs.reduce((s, sub) => s + sub.subtopics.length, 0);
  const each = n > 0 ? total / n : 0;
  return subs.map(sub => ({
    id: sub.id, name: sub.name, colorIdx: sub.colorIdx,
    subtopics: sub.subtopics.map(st => ({ ...st, hours: parseFloat(Math.max(0.5, each).toFixed(1)) })),
  }));
}
function adjustHours(plan: AllocatedPlan, sId: string, stId: string, newVal: number): AllocatedPlan {
  const flat: { sId: string; stId: string; h: number }[] = [];
  plan.subjects.forEach(s => s.subtopics.forEach(st => flat.push({ sId: s.id, stId: st.id, h: st.hours })));
  const old = flat.find(x => x.sId === sId && x.stId === stId)!.h;
  const delta = newVal - old;
  const others = flat.filter(x => !(x.sId === sId && x.stId === stId));
  const othTotal = others.reduce((s, x) => s + x.h, 0);
  const adj = others.map(x => {
    const prop = othTotal > 0 ? x.h / othTotal : 1 / others.length;
    return { ...x, h: parseFloat(Math.max(0.5, x.h - delta * prop).toFixed(1)) };
  });
  return {
    ...plan,
    subjects: plan.subjects.map(s => ({
      ...s,
      subtopics: s.subtopics.map(st => {
        if (s.id === sId && st.id === stId) return { ...st, hours: newVal };
        const a = adj.find(x => x.sId === s.id && x.stId === st.id);
        return a ? { ...st, hours: a.h } : st;
      }),
    })),
  };
}
function generateDayByDaySchedule(subjects: AllocatedSubject[], startDate: string, examDate: string, maxHoursPerDay: number): ScheduledDay[] {
  const queue: (DayTask & { remaining: number })[] = [];
  for (const sub of subjects) {
    for (const st of sub.subtopics) {
      if (st.hours > 0) queue.push({ subjectId: sub.id, subjectName: sub.name, subtopicId: st.id, subtopicName: st.name, hours: st.hours, colorIdx: sub.colorIdx, remaining: st.hours });
    }
  }
  const days: ScheduledDay[] = [];
  const totalDays = daysBetween(startDate, examDate);
  let qi = 0;
  for (let d = 0; d < totalDays && qi < queue.length; d++) {
    const dt = new Date(startDate); dt.setDate(dt.getDate() + d);
    const dateStr = dt.toISOString().slice(0, 10);
    const tasks: DayTask[] = [];
    let rem = maxHoursPerDay;
    while (rem > 0.05 && qi < queue.length) {
      const cur = queue[qi];
      const take = parseFloat(Math.min(cur.remaining, rem).toFixed(1));
      tasks.push({ subjectId: cur.subjectId, subjectName: cur.subjectName, subtopicId: cur.subtopicId, subtopicName: cur.subtopicName, hours: take, colorIdx: cur.colorIdx });
      cur.remaining = parseFloat((cur.remaining - take).toFixed(1));
      rem = parseFloat((rem - take).toFixed(1));
      if (cur.remaining <= 0.05) qi++;
    }
    if (tasks.length > 0) days.push({ dayNum: d + 1, date: dateStr, tasks, totalHours: parseFloat((maxHoursPerDay - rem).toFixed(1)) });
  }
  return days;
}
function fmtH(h: number): string {
  const wh = Math.floor(h); const m = Math.round((h - wh) * 60);
  return m === 0 ? `${wh}h` : `${wh}h ${m}m`;
}
function revisionRec(days: number) {
  if (days <= 3)  return { label: "CRITICAL", intensity: "Maximum intensity",  hoursDay: "5–6h / day", bar: "#ff1744", cls: "dark:bg-red-500/16 dark:border-red-500/28 dark:text-red-300 bg-red-50 border-red-200 text-red-700" };
  if (days <= 7)  return { label: "URGENT",   intensity: "Focused revision",   hoursDay: "3–4h / day", bar: "#fb923c", cls: "dark:bg-orange-500/14 dark:border-orange-500/24 dark:text-orange-300 bg-orange-50 border-orange-200 text-orange-700" };
  if (days <= 14) return { label: "MODERATE", intensity: "Steady review",      hoursDay: "2–3h / day", bar: "#facc15", cls: "dark:bg-yellow-500/12 dark:border-yellow-500/22 dark:text-yellow-300 bg-yellow-50 border-yellow-200 text-yellow-700" };
  return { label: "RELAXED", intensity: "Spaced learning", hoursDay: "1–2h / day", bar: "#4ade80", cls: "dark:bg-green-500/12 dark:border-green-500/20 dark:text-green-300 bg-green-50 border-green-200 text-green-600" };
}

const perfData = [
  { day: "Mon", score: 72, target: 80 },
  { day: "Tue", score: 85, target: 80 },
  { day: "Wed", score: 78, target: 80 },
  { day: "Thu", score: 91, target: 80 },
  { day: "Fri", score: 88, target: 80 },
  { day: "Sat", score: 95, target: 80 },
  { day: "Sun", score: 82, target: 80 },
];

const radarData = [
  { subject: "Math", A: 88 },
  { subject: "Physics", A: 72 },
  { subject: "Chem", A: 65 },
  { subject: "Biology", A: 91 },
  { subject: "CS", A: 96 },
  { subject: "English", A: 78 },
];

const quizScores = [
  { name: "Q1", score: 75 },
  { name: "Q2", score: 82 },
  { name: "Q3", score: 68 },
  { name: "Q4", score: 90 },
  { name: "Q5", score: 85 },
  { name: "Q6", score: 93 },
];

const blockchainTrend = [
  { t: "1m", v: 98 }, { t: "2m", v: 100 }, { t: "3m", v: 99 },
  { t: "4m", v: 100 }, { t: "5m", v: 100 }, { t: "6m", v: 98 }, { t: "7m", v: 100 },
];

const questions = [
  {
    id: 1, q: "Which data structure is used in Breadth-First Search traversal?",
    opts: ["Stack", "Queue", "Heap", "Binary Tree"], correct: 1,
    diff: "Medium", topic: "Data Structures",
    explanation: {
      simple: "BFS explores level by level. A Queue (FIFO) ensures nodes are visited in the order they were discovered — like a waiting line where first in is first served.",
      advanced: "BFS uses a FIFO Queue to guarantee O(V+E) time complexity. The queue maintains the frontier of discovered but not yet explored vertices. A Stack gives DFS; a Min-Heap gives Dijkstra's shortest path.",
      concept: "Graph Traversal",
    },
  },
  {
    id: 2, q: "What is the time complexity of binary search on a sorted array?",
    opts: ["O(n)", "O(n²)", "O(log n)", "O(n log n)"], correct: 2,
    diff: "Easy", topic: "Algorithms",
    explanation: {
      simple: "Binary search halves the search space each step: n → n/2 → n/4 → ... → 1. That takes log₂(n) steps, giving O(log n).",
      advanced: "Binary search solves T(n) = T(n/2) + O(1). By the Master Theorem this gives Θ(log n). It requires O(1) random access — unsuitable for linked lists. Space is O(1) iteratively, O(log n) recursively.",
      concept: "Divide & Conquer",
    },
  },
  {
    id: 3, q: "In OOP, which concept allows a class to inherit from multiple parent classes?",
    opts: ["Single Inheritance", "Multiple Inheritance", "Polymorphism", "Encapsulation"], correct: 1,
    diff: "Hard", topic: "OOP Concepts",
    explanation: {
      simple: "Multiple Inheritance lets a class get features from more than one parent — like a child inheriting traits from both parents simultaneously.",
      advanced: "Multiple Inheritance introduces the Diamond Problem when two parents share a common ancestor. C++ resolves it with virtual inheritance; Python uses C3 linearization (MRO). Java avoids it by restricting classes to single inheritance while allowing multiple interface implementation.",
      concept: "Object-Oriented Programming",
    },
  },
  {
    id: 4, q: "What does the CAP theorem state about distributed systems?",
    opts: [
      "A system can guarantee Consistency, Availability, and Partition tolerance simultaneously",
      "A system can only guarantee two of: Consistency, Availability, Partition tolerance",
      "Consistency and Availability are always achievable together",
      "Partition tolerance is optional in distributed systems",
    ], correct: 1,
    diff: "Hard", topic: "Distributed Systems",
    explanation: {
      simple: "CAP says pick only 2 of 3: consistent data (C), always available (A), works during network splits (P). You can never have all three perfectly at once.",
      advanced: "Proved by Brewer (2000), formalized by Gilbert & Lynch (2002). Network partitions are unavoidable in practice, so real systems choose CP (ZooKeeper, HBase) or AP (Cassandra, DynamoDB). PACELC extends this by adding latency trade-offs when no partition exists.",
      concept: "Distributed Systems",
    },
  },
  {
    id: 5, q: "Which sorting algorithm guarantees O(n log n) in all cases?",
    opts: ["Quick Sort", "Bubble Sort", "Merge Sort", "Heap Sort"], correct: 2,
    diff: "Easy", topic: "Algorithms",
    explanation: {
      simple: "Merge Sort consistently runs in O(n log n) regardless of input order. QuickSort can degrade to O(n²) in worst case.",
      advanced: "Merge Sort achieves Θ(n log n) in all cases: divides in O(log n) levels and merges in O(n) per level. It's stable and deterministic unlike QuickSort, but requires O(n) auxiliary space. HeapSort is also O(n log n) always but not stable.",
      concept: "Sorting Algorithms",
    },
  },
  {
    id: 6, q: "In SQL, which clause filters groups of rows after aggregation?",
    opts: ["WHERE", "HAVING", "GROUP BY", "FILTER"], correct: 1,
    diff: "Medium", topic: "Database Systems",
    explanation: {
      simple: "WHERE filters individual rows before grouping. HAVING filters groups after GROUP BY — it's WHERE for aggregated results like COUNT() or SUM().",
      advanced: "SQL execution order: FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY. HAVING can reference aggregate functions while WHERE cannot. Some databases allow HAVING without GROUP BY, treating the whole table as one group.",
      concept: "SQL Query Processing",
    },
  },
  {
    id: 7, q: "What is the primary purpose of the Transport Layer (Layer 4) in the OSI model?",
    opts: [
      "Routing packets across different networks",
      "Physical signal transmission over media",
      "End-to-end communication and reliable data delivery",
      "Data encryption and compression",
    ], correct: 2,
    diff: "Medium", topic: "Computer Networks",
    explanation: {
      simple: "Layer 4 connects apps on different machines. TCP ensures all data arrives in order; UDP is faster but doesn't guarantee delivery.",
      advanced: "Layer 4 provides multiplexing via port numbers, flow control, error recovery, and segmentation. TCP uses three-way handshake, sliding window, and cumulative ACKs for reliability. UDP's connectionless model achieves lower latency — ideal for DNS, VoIP, and gaming.",
      concept: "Network Architecture",
    },
  },
  {
    id: 8, q: "Which process scheduling algorithm is most susceptible to starvation?",
    opts: ["Round Robin", "First Come First Serve", "Priority Scheduling", "Shortest Job Next"], correct: 2,
    diff: "Hard", topic: "Operating Systems",
    explanation: {
      simple: "Priority Scheduling always runs the highest-priority process first. Low-priority processes may never run if high-priority ones keep arriving — this is starvation.",
      advanced: "Starvation in Priority Scheduling is mitigated by aging — incrementally boosting the priority of waiting processes over time. SJF also starves long jobs. MLFQ combines techniques: new jobs start at high priority, long-running jobs move to lower queues.",
      concept: "Process Scheduling",
    },
  },
];

const videoRecs: Record<string, { title: string; duration: string; channel: string; views: string; diff: string }[]> = {
  "Data Structures":    [{ title: "BFS & DFS Visualized", duration: "22:14", channel: "CS Dojo", views: "1.2M", diff: "Medium" }, { title: "Heaps & Priority Queues", duration: "18:07", channel: "NeetCode", views: "890K", diff: "Easy" }],
  "Algorithms":         [{ title: "Binary Search Patterns", duration: "15:33", channel: "NeetCode", views: "2.1M", diff: "Easy" }, { title: "Dynamic Programming Roadmap", duration: "45:00", channel: "Abdul Bari", views: "3.4M", diff: "Hard" }],
  "OOP Concepts":       [{ title: "SOLID Principles Explained", duration: "28:40", channel: "Fireship", views: "1.8M", diff: "Medium" }, { title: "Design Patterns in 10 min", duration: "10:22", channel: "Fireship", views: "2.3M", diff: "Hard" }],
  "Distributed Systems":[{ title: "CAP Theorem Deep Dive", duration: "34:17", channel: "Gaurav Sen", views: "1.5M", diff: "Hard" }, { title: "Consistent Hashing", duration: "19:45", channel: "ByteByteGo", views: "980K", diff: "Medium" }],
  "Database Systems":   [{ title: "SQL vs NoSQL Explained", duration: "20:12", channel: "Fireship", views: "3.2M", diff: "Easy" }, { title: "Database Indexing Deep Dive", duration: "26:38", channel: "Hussein Nasser", views: "1.1M", diff: "Hard" }],
  "Computer Networks":  [{ title: "OSI Model in 7 Minutes", duration: "7:04", channel: "NetworkChuck", views: "2.7M", diff: "Easy" }, { title: "TCP vs UDP Explained", duration: "14:30", channel: "Computerphile", views: "1.4M", diff: "Medium" }],
  "Operating Systems":  [{ title: "Process Scheduling Algorithms", duration: "32:55", channel: "Gate Smashers", views: "1.6M", diff: "Hard" }, { title: "Memory Management Explained", duration: "24:18", channel: "Neso Academy", views: "1.2M", diff: "Medium" }],
};

const tutorVideoRecs = [
  { title: "Machine Learning Crash Course", duration: "30:00", channel: "Google Developers", views: "8.4M", topic: "ML" },
  { title: "Recursion Explained with Animations", duration: "16:22", channel: "CS Dojo", views: "2.1M", topic: "Recursion" },
  { title: "Blockchain Tech Explained", duration: "19:45", channel: "3Blue1Brown", views: "5.6M", topic: "Blockchain" },
  { title: "Quantum Computing for Beginners", duration: "25:10", channel: "Veritasium", views: "9.2M", topic: "Quantum" },
];

const panicTopics = [
  "Data Structures", "Algorithms", "OOP Concepts", "Distributed Systems",
  "Database Systems", "Computer Networks", "Operating Systems",
  "Mathematics", "Digital Logic", "Computer Architecture",
  "Theory of Computation", "Compiler Design",
];

const students = [
  { name: "Arjun Sharma", score: 92, risk: "Low", progress: 92 },
  { name: "Priya Patel", score: 78, risk: "Medium", progress: 65 },
  { name: "Rahul Kumar", score: 45, risk: "High", progress: 38 },
  { name: "Sneha Gupta", score: 88, risk: "Low", progress: 88 },
  { name: "Vikram Singh", score: 62, risk: "Medium", progress: 55 },
  { name: "Ananya Reddy", score: 95, risk: "Low", progress: 95 },
];

const features = [
  { icon: Brain, title: "Adaptive AI Learning", desc: "Personalized curriculum that evolves with your cognitive patterns and learning velocity in real time.", color: "cyan" },
  { icon: Target, title: "Dynamic Quiz Engine", desc: "AI-generated assessments adapting difficulty live based on your performance trajectory.", color: "red" },
  { icon: Shield, title: "Blockchain Exams", desc: "Tamper-proof examination papers secured on a decentralized blockchain network.", color: "cyan" },
  { icon: Award, title: "Verifiable Certificates", desc: "Stellar blockchain-anchored credentials that employers can instantly verify.", color: "red" },
  { icon: BarChart3, title: "Neural Analytics", desc: "Deep performance mapping with predictive insights and learning trajectory modeling.", color: "cyan" },
  { icon: Zap, title: "Focus Intelligence", desc: "AI-powered attention monitoring and cognitive load optimization for peak output.", color: "red" },
];

const initialChat = [
  { role: "ai", text: "Hello! I'm NeuroAI, your intelligent learning assistant. What would you like to explore today?" },
  { role: "user", text: "Can you explain quantum entanglement in simple terms?" },
  { role: "ai", text: "Great choice! Quantum entanglement is a phenomenon where two particles become correlated so that measuring one instantly tells you about its partner — no matter how far apart they are. Einstein called it 'spooky action at a distance.' Think of it like two magic coins: flip one and the other always lands opposite, instantly, across any distance." },
];

const G = `
  @keyframes cyberGlow {
    0%,100%{box-shadow:0 0 8px rgba(0,229,255,.3),0 0 20px rgba(0,229,255,.1);}
    50%{box-shadow:0 0 18px rgba(0,229,255,.6),0 0 40px rgba(0,229,255,.3);}
  }
  @keyframes redGlow {
    0%,100%{box-shadow:0 0 8px rgba(255,23,68,.4),0 0 20px rgba(255,23,68,.15);}
    50%{box-shadow:0 0 22px rgba(255,23,68,.7),0 0 44px rgba(255,23,68,.3);}
  }
  @keyframes neonPulse {0%,100%{opacity:1;}50%{opacity:.45;}}
  @keyframes blink {0%,100%{opacity:1;}50%{opacity:0;}}
  @keyframes floatUp {0%,100%{transform:translateY(0);}50%{transform:translateY(-7px);}}
  @keyframes scanline {0%{top:-2px;}100%{top:100%;}}
  @keyframes shimmer {0%{left:-100%;}100%{left:100%;}}
  .cyber-glow{animation:cyberGlow 3s ease-in-out infinite;}
  .red-glow{animation:redGlow 2.5s ease-in-out infinite;}
  .neon-pulse{animation:neonPulse 2s ease-in-out infinite;}
  .blink{animation:blink 1s step-end infinite;}
  .float{animation:floatUp 4s ease-in-out infinite;}
  .scrollbar-hide::-webkit-scrollbar{display:none;}
  .scrollbar-hide{-ms-overflow-style:none;scrollbar-width:none;}
  .font-orbitron{font-family:'Orbitron',monospace;}
  .font-playfair{font-family:'Playfair Display',serif;}
  .font-mono-jb{font-family:'JetBrains Mono',monospace;}
  .bg-grid{background-image:linear-gradient(rgba(0,229,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(0,229,255,.04) 1px,transparent 1px);background-size:60px 60px;}
  .bg-grid-light{background-image:linear-gradient(rgba(37,99,235,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(37,99,235,.05) 1px,transparent 1px);background-size:60px 60px;}
  .text-neon-c{color:#00e5ff;text-shadow:0 0 10px rgba(0,229,255,.5);}
  .text-neon-r{color:#ff1744;text-shadow:0 0 10px rgba(255,23,68,.5);}
  .grad-hero{background:linear-gradient(135deg,#fff 0%,#e2e2f4 30%,#00e5ff 65%,#ff1744 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
  .hero-top{background:linear-gradient(135deg,#1e40af 0%,#2563eb 40%,#6366f1 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
  .dark .hero-top{background:linear-gradient(135deg,#fff 0%,#e2e2f4 30%,#00e5ff 65%,#ff1744 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
  .hero-bottom{color:#0f172a;}
  .dark .hero-bottom{color:#ffffff;}
  .grad-cyan{background:linear-gradient(90deg,#00e5ff,#0099cc);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
  .grad-red{background:linear-gradient(90deg,#ff1744,#ff6b6b);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
  .card{background:#fff;border:1px solid rgba(0,0,0,.08);border-radius:.875rem;}
  .dark .card{background:rgba(13,13,26,.88);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border:1px solid rgba(0,229,255,.13);}
  .surface{background:#f8faff;}
  .dark .surface{background:#080810;}
  .nav-bg{background:rgba(248,250,255,.95);backdrop-filter:blur(20px);border-bottom:1px solid rgba(0,0,0,.08);}
  .dark .nav-bg{background:rgba(5,5,8,.96);backdrop-filter:blur(20px);border-bottom:1px solid rgba(0,229,255,.1);}
  .btn-shine{position:relative;overflow:hidden;}
  .btn-shine::before{content:'';position:absolute;top:0;left:-100%;width:100%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.12),transparent);transition:left .5s;}
  .btn-shine:hover::before{left:100%;}
  .exam-scan::after{content:'';position:absolute;left:0;right:0;height:1px;background:linear-gradient(90deg,transparent,rgba(0,229,255,.6),transparent);animation:scanline 3s linear infinite;}
  .tooltip-dark .recharts-tooltip-wrapper .recharts-default-tooltip{background:#0d0d1a!important;border:1px solid rgba(0,229,255,.2)!important;border-radius:8px!important;font-size:11px!important;}
  .logo-accent{color:#00e5ff;}
  .dark .logo-accent{color:#00e5ff;}
  :not(.dark) .logo-accent{background:linear-gradient(90deg,#2563eb,#6366f1);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;}
`;

function Navbar({ page, setPage, dark, setDark }: {
  page: Page; setPage: (p: Page) => void; dark: boolean; setDark: (d: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const navItems: { label: string; page: Page; icon: any }[] = [
    { label: "Home", page: "landing", icon: LayoutDashboard },
    { label: "Dashboard", page: "dashboard", icon: BarChart3 },
    { label: "AI Tutor", page: "tutor", icon: Brain },
    { label: "Quizzes", page: "quiz", icon: BookOpen },
    { label: "Timetable", page: "timetable", icon: Calendar },
    { label: "Pomodoro", page: "pomodoro", icon: Timer },
    { label: "Panic Mode", page: "panic", icon: AlertCircle },
    { label: "Certificates", page: "certificate", icon: Award },
    { label: "Admin", page: "admin", icon: Settings },
  ];
  return (
    <nav className="nav-bg fixed top-0 left-0 right-0 z-50 h-16 flex items-center px-5">
      <button onClick={() => setPage("landing")} className="flex items-center gap-2.5 mr-8 flex-shrink-0">
        <div className="w-8 h-8 rounded-lg flex items-center justify-center dark:bg-cyan-400/15 dark:border dark:border-cyan-400/35 bg-white border border-blue-200 shadow-sm shadow-blue-100">
          <Brain size={17} className="dark:text-cyan-400 text-blue-600" />
        </div>
        <span className="font-orbitron text-xs font-bold tracking-widest dark:text-white text-slate-800">
          NEURO<span className="logo-accent">LEARN</span>
        </span>
      </button>
      <div className="hidden md:flex items-center gap-0.5 flex-1">
        {navItems.map(item => (
          <button
            key={item.page}
            onClick={() => setPage(item.page)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium tracking-wide transition-all ${
              page === item.page
                ? "dark:bg-cyan-400/12 dark:text-cyan-400 dark:border dark:border-cyan-400/25 bg-blue-50 text-blue-600 border border-blue-200"
                : "dark:text-gray-400 dark:hover:text-white dark:hover:bg-white/5 text-gray-500 hover:text-gray-900 hover:bg-gray-100"
            }`}
          >
            <item.icon size={12} />{item.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2.5 ml-auto">
        <button
          onClick={() => setPage("exam")}
          className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all dark:bg-red-500/12 dark:text-red-400 dark:border dark:border-red-500/25 dark:hover:bg-red-500/20 bg-red-50 text-red-600 border border-red-200 hover:bg-red-100"
        >
          <Lock size={11} />Exam Vault
        </button>
        <button
          onClick={() => setDark(!dark)}
          className="w-9 h-9 rounded-lg flex items-center justify-center transition-all dark:bg-white/5 dark:text-gray-400 dark:hover:text-white dark:border dark:border-white/8 bg-gray-100 text-gray-500 hover:text-gray-900 hover:bg-gray-200"
        >
          {dark ? <Sun size={14} /> : <Moon size={14} />}
        </button>
        <div className="w-9 h-9 rounded-lg flex items-center justify-center text-xs font-bold font-orbitron dark:bg-cyan-400/15 dark:text-cyan-400 dark:border dark:border-cyan-400/25 bg-blue-100 text-blue-600">
          AS
        </div>
        <button className="md:hidden w-9 h-9 rounded-lg flex items-center justify-center dark:text-gray-400 text-gray-600" onClick={() => setOpen(!open)}>
          {open ? <X size={16} /> : <Menu size={16} />}
        </button>
      </div>
      {open && (
        <div className="absolute top-16 left-0 right-0 card md:hidden border-t-0 rounded-t-none py-2 px-4 space-y-1">
          {navItems.map(item => (
            <button key={item.page} onClick={() => { setPage(item.page); setOpen(false); }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm dark:text-gray-300 text-gray-700 dark:hover:bg-white/5 hover:bg-gray-50">
              <item.icon size={14} />{item.label}
            </button>
          ))}
        </div>
      )}
    </nav>
  );
}

function LandingPage({ setPage }: { setPage: (p: Page) => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="min-h-screen pt-16 dark:bg-[#050508] bg-[#f8faff]">
      <section className="relative min-h-screen flex flex-col items-center justify-center px-6 overflow-hidden dark:bg-grid bg-grid-light">
        <div className="absolute top-1/4 left-1/4 w-80 h-80 rounded-full dark:bg-cyan-500/6 bg-blue-400/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/3 right-1/4 w-96 h-96 rounded-full dark:bg-red-500/5 bg-red-400/6 blur-3xl pointer-events-none" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full dark:bg-cyan-500/3 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col items-center text-center">
          <div className="mb-8 inline-flex items-center gap-2 px-4 py-2 rounded-full dark:bg-cyan-400/8 dark:border dark:border-cyan-400/20 bg-blue-50 border border-blue-200 dark:text-cyan-400 text-blue-600 text-xs font-medium tracking-widest font-orbitron">
            <Sparkles size={11} />BY CODE CRAFTERS · AI HACKATHON 2026
          </div>

          <h1 className="font-orbitron text-center mb-5 leading-none" style={{ fontSize: "clamp(3.5rem,9vw,8rem)", fontWeight: 900 }}>
            <span className="hero-top">NEURO</span>
            <br />
            <span className="hero-bottom" style={{ fontSize: "clamp(2.5rem,6vw,5.5rem)" }}>LEARN</span>
          </h1>

          <p className="font-playfair text-center max-w-2xl mb-4 dark:text-gray-200 text-gray-700 text-xl md:text-2xl leading-relaxed">
            AI-Powered Adaptive Learning &amp; Secure Examination Ecosystem
          </p>
          <p className="text-center max-w-xl mb-12 dark:text-gray-500 text-gray-500 text-sm leading-relaxed">
            The future of education — intelligent, blockchain-verified, and unbreakable.
          </p>

          <div className="flex flex-col sm:flex-row gap-4 mb-20">
            <div className="relative">
              <button
                onClick={() => setMenuOpen(o => !o)}
                className="btn-shine cyber-glow dark:bg-cyan-400/15 dark:hover:bg-cyan-400/22 dark:text-cyan-400 dark:border dark:border-cyan-400/35 bg-blue-600 hover:bg-blue-700 text-white border border-transparent px-8 py-3.5 rounded-xl font-medium text-sm tracking-wide transition-all flex items-center gap-2"
              >
                <Brain size={15} />Start Learning
                <ChevronRight size={13} className={`transition-transform duration-200 ${menuOpen ? "rotate-90" : ""}`} />
              </button>
              {menuOpen && (
                <div className="absolute top-full left-0 mt-2 w-60 rounded-2xl dark:bg-[#0d0d1a] bg-white dark:border dark:border-cyan-400/18 border border-gray-200 shadow-2xl z-50 overflow-hidden">
                  {[
                    { label: "Create Study Plan", sub: "Subjects, schedule & timetable", pg: "timetable" as Page, icon: "cal" },
                    { label: "View Dashboard",    sub: "Progress and analytics",          pg: "dashboard"  as Page, icon: "bar" },
                    { label: "Ask AI Tutor",      sub: "Get instant help on any topic",   pg: "tutor"      as Page, icon: "brain" },
                  ].map(item => (
                    <button
                      key={item.label}
                      onClick={() => { setPage(item.pg); setMenuOpen(false); }}
                      className="w-full flex items-start gap-3 px-4 py-3.5 text-left hover:dark:bg-cyan-400/8 hover:bg-blue-50 transition-colors group"
                    >
                      <div className="w-7 h-7 rounded-lg dark:bg-cyan-400/12 bg-blue-100 flex items-center justify-center flex-shrink-0 mt-0.5 group-hover:dark:bg-cyan-400/20 group-hover:bg-blue-200 transition-colors">
                        {item.icon === "cal"   && <Calendar  size={13} className="dark:text-cyan-400 text-blue-600" />}
                        {item.icon === "bar"   && <BarChart3 size={13} className="dark:text-cyan-400 text-blue-600" />}
                        {item.icon === "brain" && <Brain     size={13} className="dark:text-cyan-400 text-blue-600" />}
                      </div>
                      <div>
                        <p className="text-sm font-medium dark:text-white text-gray-900">{item.label}</p>
                        <p className="text-xs dark:text-gray-500 text-gray-400">{item.sub}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={() => setPage("exam")}
              className="btn-shine dark:bg-red-500/10 dark:hover:bg-red-500/18 dark:text-red-400 dark:border dark:border-red-500/28 bg-white hover:bg-red-50 text-red-600 border border-red-200 px-8 py-3.5 rounded-xl font-medium text-sm tracking-wide transition-all flex items-center gap-2"
            >
              <Shield size={15} />Secure Exam Vault
            </button>
          </div>

          <div className="flex flex-wrap justify-center gap-10 mb-20">
            {[
              { value: "50K+", label: "Students Enrolled" },
              { value: "99.9%", label: "Uptime Guarantee" },
              { value: "12K+", label: "Verified Certificates" },
              { value: "∞", label: "AI Learning Paths" },
            ].map(stat => (
              <div key={stat.label} className="text-center">
                <div className="font-orbitron text-2xl font-bold dark:text-neon-c text-blue-600 mb-1">{stat.value}</div>
                <div className="text-xs dark:text-gray-500 text-gray-400 tracking-wider">{stat.label}</div>
              </div>
            ))}
          </div>

          <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {features.map(f => (
              <div
                key={f.title}
                className="card p-6 cursor-pointer transition-all duration-300 hover:-translate-y-1 hover:shadow-lg group"
              >
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-4 border ${
                  f.color === "cyan"
                    ? "dark:bg-cyan-400/12 dark:border-cyan-400/25 bg-blue-50 border-blue-200"
                    : "dark:bg-red-400/12 dark:border-red-400/25 bg-red-50 border-red-200"
                }`}>
                  <f.icon size={17} className={f.color === "cyan" ? "dark:text-cyan-400 text-blue-600" : "dark:text-red-400 text-red-500"} />
                </div>
                <h3 className="font-semibold mb-2 dark:text-white text-gray-900 text-sm">{f.title}</h3>
                <p className="text-xs dark:text-gray-400 text-gray-500 leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-20 mb-12">
            <p className="font-orbitron text-xs tracking-[0.4em] dark:text-gray-700 text-gray-400">
              BUILT BY CODE CRAFTERS · POWERED BY AI · SECURED BY STELLAR BLOCKCHAIN
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function TopicsForToday() {
  const defaultTopics = ["Graph Algorithms", "Dynamic Programming", "OS Scheduling"];
  const [topics, setTopics] = useState<string[]>(defaultTopics);
  const [input, setInput] = useState("");

  function addTopic() {
    const v = input.trim();
    if (!v || topics.includes(v)) return;
    setTopics(prev => [...prev, v]);
    setInput("");
  }
  function removeTopic(t: string) { setTopics(prev => prev.filter(x => x !== t)); }
  function moveUp(i: number) {
    if (i === 0) return;
    setTopics(prev => { const n = [...prev]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; });
  }
  function moveDown(i: number) {
    setTopics(prev => { if (i >= prev.length - 1) return prev; const n = [...prev]; [n[i], n[i + 1]] = [n[i + 1], n[i]]; return n; });
  }

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-4">
        <Tag size={13} className="dark:text-cyan-400 text-blue-600" />
        <h3 className="font-medium text-sm dark:text-white text-gray-900">Topics for Today</h3>
        <span className="ml-auto text-xs dark:text-gray-500 text-gray-400 font-orbitron">{topics.length} topics</span>
      </div>
      <div className="space-y-1.5 mb-3">
        {topics.map((t, i) => (
          <div key={t} className="flex items-center gap-2 group px-3 py-2 rounded-xl dark:bg-white/3 bg-gray-50 dark:hover:bg-white/5 hover:bg-gray-100 transition-all">
            <div className="w-1.5 h-1.5 rounded-full dark:bg-cyan-400 bg-blue-500 flex-shrink-0" />
            <span className="flex-1 text-xs dark:text-gray-200 text-gray-700 truncate">{t}</span>
            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <button onClick={() => moveUp(i)} className="w-5 h-5 rounded flex items-center justify-center dark:hover:bg-white/10 hover:bg-gray-200 transition-colors disabled:opacity-30" disabled={i === 0}>
                <ArrowUp size={9} className="dark:text-gray-400 text-gray-500" />
              </button>
              <button onClick={() => moveDown(i)} className="w-5 h-5 rounded flex items-center justify-center dark:hover:bg-white/10 hover:bg-gray-200 transition-colors disabled:opacity-30" disabled={i === topics.length - 1}>
                <ArrowDown size={9} className="dark:text-gray-400 text-gray-500" />
              </button>
              <button onClick={() => removeTopic(t)} className="w-5 h-5 rounded flex items-center justify-center hover:dark:bg-red-500/18 hover:bg-red-100 transition-colors">
                <X size={9} className="dark:text-red-400 text-red-500" />
              </button>
            </div>
          </div>
        ))}
        {topics.length === 0 && (
          <p className="text-xs text-center py-4 dark:text-gray-600 text-gray-400">No topics yet. Add some below.</p>
        )}
      </div>
      <div className="flex gap-2">
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTopic(); } }}
          placeholder="Add a topic…"
          className="flex-1 dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2 text-xs dark:text-white text-gray-800 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all"
        />
        <button onClick={addTopic}
          className="px-3 py-2 rounded-xl text-xs dark:bg-cyan-400/14 dark:border dark:border-cyan-400/25 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 dark:hover:bg-cyan-400/22 transition-all flex items-center gap-1">
          <Plus size={11} />Add
        </button>
      </div>
    </div>
  );
}

function StudentDashboard({ setPage }: { setPage: (p: Page) => void }) {
  const sideItems = [
    { icon: LayoutDashboard, label: "Overview", active: true, page: undefined },
    { icon: Brain, label: "AI Tutor", page: "tutor" as Page },
    { icon: BookOpen, label: "Quizzes", page: "quiz" as Page },
    { icon: Shield, label: "Exam Vault", page: "exam" as Page },
    { icon: Award, label: "Certificates", page: "certificate" as Page },
    { icon: Settings, label: "Settings", page: undefined },
  ];
  return (
    <div className="flex pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff]">
      <aside className="hidden md:flex flex-col w-[68px] fixed left-0 top-16 bottom-0 surface dark:border-r dark:border-cyan-400/8 border-r border-gray-200 z-40 pt-5 pb-4 items-center gap-2">
        {sideItems.map(item => (
          <button
            key={item.label}
            onClick={() => item.page && setPage(item.page)}
            title={item.label}
            className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all ${
              item.active
                ? "dark:bg-cyan-400/18 dark:text-cyan-400 dark:border dark:border-cyan-400/28 bg-blue-50 text-blue-600 border border-blue-200"
                : "dark:text-gray-600 dark:hover:text-gray-200 dark:hover:bg-white/5 text-gray-400 hover:text-gray-700 hover:bg-gray-100"
            }`}
          >
            <item.icon size={15} />
          </button>
        ))}
      </aside>

      <main className="flex-1 md:ml-[68px] p-5 md:p-7 min-w-0">
        <div className="flex items-start justify-between mb-7 flex-wrap gap-4">
          <div>
            <h1 className="font-playfair text-2xl font-semibold dark:text-white text-gray-900">
              Welcome back, <span className="dark:text-neon-c text-blue-600">Arjun</span>
            </h1>
            <p className="text-sm dark:text-gray-500 text-gray-400 mt-1">Your AI-optimized learning path continues. Day 24 of 30.</p>
          </div>
          <div className="card px-4 py-2 flex items-center gap-2">
            <Flame size={15} className="text-orange-400" />
            <span className="font-bold font-orbitron text-base dark:text-white text-gray-900">24</span>
            <span className="text-xs dark:text-gray-400 text-gray-500">day streak</span>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {[
            { label: "Focus Score",     value: "94%",  icon: Target,   color: "cyan", delta: "+8% this week" },
            { label: "Quiz Average",    value: "82.4", icon: BookOpen, color: "red",  delta: "+5.2 pts" },
            { label: "Exam Readiness",  value: "78%",  icon: BadgeCheck, color: "cyan", delta: "3 days left" },
            { label: "Class Rank",      value: "#3",   icon: Star,     color: "red",  delta: "↑ 2 spots" },
          ].map(stat => (
            <div key={stat.label} className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs dark:text-gray-500 text-gray-400">{stat.label}</span>
                <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${stat.color === "cyan" ? "dark:bg-cyan-400/12 bg-blue-50" : "dark:bg-red-400/12 bg-red-50"}`}>
                  <stat.icon size={13} className={stat.color === "cyan" ? "dark:text-cyan-400 text-blue-600" : "dark:text-red-400 text-red-500"} />
                </div>
              </div>
              <div className="font-orbitron font-bold text-2xl dark:text-white text-gray-900">{stat.value}</div>
              <div className="text-xs text-green-400 mt-1">{stat.delta}</div>
            </div>
          ))}
        </div>

        {/* Exam readiness + streak row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-5">
          {/* Readiness meter */}
          <div className="card p-5">
            <h3 className="font-medium text-sm dark:text-white text-gray-900 mb-4 flex items-center gap-2">
              <BadgeCheck size={13} className="dark:text-cyan-400 text-blue-600" />Exam Readiness
            </h3>
            <div className="flex items-center gap-4">
              <div className="relative w-20 h-20 flex-shrink-0">
                <svg viewBox="0 0 80 80" className="rotate-[-90deg] w-20 h-20">
                  <circle cx="40" cy="40" r="34" fill="none" strokeWidth="7" className="dark:stroke-white/6 stroke-gray-200" />
                  <circle cx="40" cy="40" r="34" fill="none" strokeWidth="7" stroke="#00e5ff"
                    strokeDasharray={`${2 * Math.PI * 34}`}
                    strokeDashoffset={`${2 * Math.PI * 34 * (1 - 0.78)}`}
                    strokeLinecap="round" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="font-orbitron font-bold text-sm dark:text-cyan-400 text-blue-600">78%</span>
                </div>
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                {[{ l: "Concepts", v: 85 }, { l: "Practice", v: 72 }, { l: "Mock Tests", v: 68 }].map(x => (
                  <div key={x.l}>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="dark:text-gray-400 text-gray-500">{x.l}</span>
                      <span className="dark:text-gray-300 text-gray-600 font-medium">{x.v}%</span>
                    </div>
                    <div className="h-1 rounded-full dark:bg-white/6 bg-gray-200 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${x.v}%`, background: x.v >= 80 ? "#4ade80" : x.v >= 65 ? "#facc15" : "#f87171" }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Streak calendar */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-sm dark:text-white text-gray-900 flex items-center gap-2">
                <Flame size={13} className="text-orange-400" />Streak
              </h3>
              <span className="font-orbitron font-bold dark:text-white text-gray-900">24 <span className="text-xs dark:text-gray-400 text-gray-500 font-inter font-normal">days</span></span>
            </div>
            <div className="grid grid-cols-7 gap-1 mb-2">
              {["M","T","W","T","F","S","S"].map((d, i) => <p key={i} className="text-[9px] dark:text-gray-600 text-gray-400 text-center">{d}</p>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: 28 }).map((_, i) => {
                const active = i < 24 && Math.random() > 0.15;
                const today  = i === 23;
                return (
                  <div key={i} className={`h-4 rounded-sm transition-all ${
                    today  ? "dark:bg-cyan-400 bg-blue-500 ring-2 ring-offset-1 dark:ring-cyan-400/50 ring-blue-400 dark:ring-offset-[#0d0d1a] ring-offset-white"
                    : active ? "dark:bg-cyan-400/50 bg-blue-300"
                             : "dark:bg-white/5 bg-gray-100"
                  }`} />
                );
              })}
            </div>
          </div>

          {/* Weak topics heatmap */}
          <div className="card p-5">
            <h3 className="font-medium text-sm dark:text-white text-gray-900 mb-4 flex items-center gap-2">
              <TrendingDown size={13} className="dark:text-red-400 text-red-500" />Weak Topics
            </h3>
            <div className="space-y-2">
              {[
                { t: "Graph Algorithms",   pct: 38, c: "#f87171" },
                { t: "Dynamic Programming", pct: 52, c: "#fb923c" },
                { t: "OS Scheduling",       pct: 61, c: "#facc15" },
                { t: "CAP Theorem",         pct: 65, c: "#facc15" },
                { t: "SQL Joins",           pct: 74, c: "#4ade80" },
              ].map(x => (
                <div key={x.t}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="dark:text-gray-400 text-gray-500 truncate">{x.t}</span>
                    <span className="font-orbitron font-bold ml-2 flex-shrink-0" style={{ color: x.c }}>{x.pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full dark:bg-white/6 bg-gray-100 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${x.pct}%`, background: x.c }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-5">
          <div className="lg:col-span-2 card p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-sm dark:text-white text-gray-900">Learning Performance</h3>
              <span className="text-xs dark:text-gray-500 text-gray-400">Last 7 days</span>
            </div>
            <ResponsiveContainer width="100%" height={175}>
              <AreaChart data={perfData}>
                <CartesianGrid key="grid" strokeDasharray="3 3" stroke="rgba(128,128,180,.07)" />
                <XAxis key="xaxis" dataKey="day" tick={{ fill: "#6b7280", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis key="yaxis" tick={{ fill: "#6b7280", fontSize: 11 }} axisLine={false} tickLine={false} domain={[50, 100]} />
                <Tooltip key="tooltip" contentStyle={{ background: "#0d0d1a", border: "1px solid rgba(0,229,255,.2)", borderRadius: "8px", fontSize: 11 }} labelStyle={{ color: "#00e5ff" }} />
                <Area key="area-score" type="monotone" dataKey="score" stroke="#00e5ff" strokeWidth={2} fill="#00e5ff" fillOpacity={0.12} name="Score" />
                <Area key="area-target" type="monotone" dataKey="target" stroke="#ff1744" strokeWidth={1.5} strokeDasharray="5 5" fill="#ff1744" fillOpacity={0.07} name="Target" />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="card p-5">
            <h3 className="font-medium text-sm dark:text-white text-gray-900 mb-4">Subject Mastery</h3>
            <ResponsiveContainer width="100%" height={175}>
              <RadarChart data={radarData}>
                <PolarGrid key="polargrid" stroke="rgba(0,229,255,.1)" />
                <PolarAngleAxis key="polaraxis" dataKey="subject" tick={{ fill: "#6b7280", fontSize: 10 }} />
                <Radar key="radar" name="Score" dataKey="A" stroke="#00e5ff" fill="#00e5ff" fillOpacity={0.15} strokeWidth={2} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-5">
          <div className="lg:col-span-2">
            <TopicsForToday />
          </div>
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <AlertCircle size={13} className="dark:text-red-400 text-red-500" />
              <h3 className="font-medium text-sm dark:text-white text-gray-900">Quick Actions</h3>
            </div>
            <div className="space-y-2">
              {[
                { label: "Start AI Quiz", sub: "Personalized by AI", color: "cyan", pg: "quiz" as Page },
                { label: "Talk to AI Tutor", sub: "Any topic, any time", color: "cyan", pg: "tutor" as Page },
                { label: "Panic Mode", sub: "Emergency study plan", color: "red", pg: "panic" as Page },
              ].map(item => (
                <button key={item.label} onClick={() => setPage(item.pg)}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                    item.color === "red"
                      ? "dark:bg-red-500/8 dark:border dark:border-red-500/18 dark:text-red-400 bg-red-50 border border-red-100 text-red-600 hover:dark:bg-red-500/16 hover:bg-red-100"
                      : "dark:bg-white/4 dark:border dark:border-white/8 dark:text-gray-200 bg-gray-50 border border-gray-200 text-gray-700 hover:dark:bg-white/8 hover:bg-gray-100"
                  }`}>
                  <div className="text-left">
                    <p className="text-xs font-semibold">{item.label}</p>
                    <p className="text-[10px] dark:text-gray-500 text-gray-400 mt-0.5">{item.sub}</p>
                  </div>
                  <ArrowRight size={13} className="flex-shrink-0 opacity-50" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 card p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-medium text-sm dark:text-white text-gray-900">Recent Quizzes</h3>
              <button onClick={() => setPage("quiz")} className="text-xs dark:text-cyan-400 text-blue-600 hover:underline flex items-center gap-1">
                View all<ChevronRight size={11} />
              </button>
            </div>
            <div className="space-y-0">
              {[
                { name: "Data Structures & Algorithms", score: 92, diff: "Hard", time: "2 hours ago" },
                { name: "Object-Oriented Programming", score: 78, diff: "Medium", time: "Yesterday" },
                { name: "Database Management Systems", score: 85, diff: "Medium", time: "2 days ago" },
                { name: "Computer Networks", score: 71, diff: "Easy", time: "3 days ago" },
              ].map(quiz => (
                <div key={quiz.name} className="flex items-center justify-between py-3 dark:border-b dark:border-white/4 border-b border-gray-100 last:border-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-1 h-9 rounded-full flex-shrink-0 ${
                      quiz.score >= 90 ? "bg-green-400" : quiz.score >= 75 ? "bg-yellow-400" : "bg-red-400"
                    }`} />
                    <div className="min-w-0">
                      <p className="text-sm dark:text-gray-200 text-gray-800 font-medium truncate">{quiz.name}</p>
                      <p className="text-xs dark:text-gray-500 text-gray-400 mt-0.5">{quiz.time}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0 ml-3">
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      quiz.diff === "Hard" ? "dark:bg-red-500/15 dark:text-red-400 bg-red-50 text-red-600" :
                      quiz.diff === "Medium" ? "dark:bg-yellow-500/15 dark:text-yellow-400 bg-yellow-50 text-yellow-600" :
                      "dark:bg-green-500/15 dark:text-green-400 bg-green-50 text-green-600"
                    }`}>{quiz.diff}</span>
                    <span className="font-orbitron text-sm font-bold dark:text-white text-gray-900 w-10 text-right">{quiz.score}%</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={13} className="dark:text-cyan-400 text-blue-600" />
              <h3 className="font-medium text-sm dark:text-white text-gray-900">AI Recommendations</h3>
            </div>
            <div className="space-y-2 mb-5">
              {[
                { topic: "Graph Algorithms", reason: "Weak area detected", icon: Network, priority: "high" },
                { topic: "Dynamic Programming", reason: "Next in curriculum", icon: Layers, priority: "medium" },
                { topic: "System Design", reason: "Exam prep flagged", icon: Cpu, priority: "medium" },
              ].map(rec => (
                <button
                  key={rec.topic}
                  onClick={() => setPage("tutor")}
                  className="w-full text-left p-3 rounded-xl dark:bg-white/3 dark:hover:bg-white/5 bg-gray-50 hover:bg-gray-100 transition-all group"
                >
                  <div className="flex items-start gap-2">
                    <rec.icon size={13} className={`mt-0.5 flex-shrink-0 ${
                      rec.priority === "high" ? "dark:text-red-400 text-red-500" : "dark:text-cyan-400 text-blue-500"
                    }`} />
                    <div className="min-w-0">
                      <p className="text-xs font-medium dark:text-white text-gray-900">{rec.topic}</p>
                      <p className="text-xs dark:text-gray-500 text-gray-400 mt-0.5">{rec.reason}</p>
                    </div>
                    <ArrowRight size={11} className="ml-auto mt-0.5 dark:text-gray-600 text-gray-300 group-hover:dark:text-cyan-400 group-hover:text-blue-500 transition-colors flex-shrink-0" />
                  </div>
                </button>
              ))}
            </div>
            <div className="dark:border-t dark:border-white/5 border-t border-gray-100 pt-4">
              <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider mb-2">UPCOMING EXAM</p>
              <div className="dark:bg-red-500/8 dark:border dark:border-red-500/18 bg-red-50 border border-red-100 rounded-xl p-3">
                <p className="text-xs font-medium dark:text-red-300 text-red-700">Final Semester CS Exam</p>
                <p className="text-xs dark:text-red-400 text-red-500 mt-1 flex items-center gap-1">
                  <Clock size={10} />3 days remaining
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

function AITutor() {
  const [messages, setMessages] = useState(initialChat);
  const [input, setInput] = useState("");
  const [level, setLevel] = useState<"beginner" | "advanced">("beginner");
  const [loading, setLoading] = useState(false);
  const [pdfContext, setPdfContext] = useState<string | null>(null);
  const [pdfName, setPdfName] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function sendMessage() {
    if (!input.trim() || loading) return;
    const userInput = input;
    setMessages(prev => [...prev, { role: "user" as const, text: userInput }]);
    setInput("");
    setLoading(true);
    setMessages(prev => [...prev, { role: "ai" as const, text: "" }]);

    const system = level === "beginner"
      ? "You are NeuroAI, a friendly educational tutor. Explain clearly with real-world analogies and simple language. Be encouraging and concise."
      : "You are NeuroAI, an advanced academic tutor. Provide technically precise, in-depth explanations with formal definitions, algorithms, and theoretical depth.";
    const context = pdfContext ? `\n\nDocument context:\n${pdfContext.slice(0, 3000)}` : "";
    const prompt = `${system}${context}\n\nStudent asks: ${userInput}`;

    abortRef.current = new AbortController();
    try {
      await geminiStream(prompt, (chunk) => {
        setMessages(prev => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: "ai" as const, text: updated[updated.length - 1].text + chunk };
          return updated;
        });
      }, abortRef.current.signal);
    } catch (err: unknown) {
      if ((err as Error).name !== "AbortError") {
        setMessages(prev => {
          const updated = [...prev];
          updated[updated.length - 1] = { role: "ai" as const, text: "Connection error — please try again." };
          return updated;
        });
      }
    } finally {
      setLoading(false);
    }
  }

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdfLoading(true);
    setPdfName(file.name);
    try {
      if (file.type === "application/pdf") {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = "";
        bytes.forEach(b => { binary += String.fromCharCode(b); });
        const base64 = btoa(binary);
        const summary = await geminiCallWithFile(
          "Summarize the key topics and content of this document in a concise paragraph for an AI tutor's context.",
          base64, "application/pdf"
        );
        setPdfContext(summary);
        setMessages(prev => [...prev, { role: "ai" as const, text: `📄 I've read **${file.name}**. ${summary}\n\nAsk me anything about this document!` }]);
      } else {
        const text = await file.text();
        setPdfContext(text.slice(0, 5000));
        setMessages(prev => [...prev, { role: "ai" as const, text: `📄 Loaded **${file.name}**. I can now answer questions about this document!` }]);
      }
    } catch {
      setMessages(prev => [...prev, { role: "ai" as const, text: "Failed to read the file. Try a .txt file if PDF fails." }]);
    } finally {
      setPdfLoading(false);
    }
    e.target.value = "";
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const suggestions = ["Explain recursion visually", "What is machine learning?", "Newton's laws of motion", "How does blockchain work?", "Photosynthesis process"];

  return (
    <div className="flex pt-16 h-screen dark:bg-[#050508] bg-[#f8faff]">
      <aside className="hidden lg:flex flex-col w-60 surface dark:border-r dark:border-cyan-400/8 border-r border-gray-200 pt-6 px-4 pb-4 overflow-y-auto scrollbar-hide flex-shrink-0">
        <div className="mb-6">
          <p className="text-xs dark:text-gray-500 text-gray-400 mb-2 font-orbitron tracking-wider">EXPLANATION LEVEL</p>
          <div className="flex rounded-xl overflow-hidden dark:border dark:border-cyan-400/18 border border-gray-200">
            {(["beginner", "advanced"] as const).map(l => (
              <button
                key={l}
                onClick={() => setLevel(l)}
                className={`flex-1 py-2 text-xs font-medium transition-all capitalize ${
                  level === l
                    ? l === "beginner"
                      ? "dark:bg-cyan-400/20 dark:text-cyan-400 bg-blue-600 text-white"
                      : "dark:bg-red-500/20 dark:text-red-400 bg-purple-600 text-white"
                    : "dark:text-gray-500 dark:hover:text-gray-200 text-gray-400 hover:text-gray-700"
                }`}
              >{l}</button>
            ))}
          </div>
        </div>

        <div className="mb-6">
          <p className="text-xs dark:text-gray-500 text-gray-400 mb-2 font-orbitron tracking-wider">STUDY MATERIALS</p>
          <input ref={fileInputRef} type="file" accept=".pdf,.txt,.md" className="hidden" onChange={handlePdfUpload} />
          <button onClick={() => fileInputRef.current?.click()} disabled={pdfLoading}
            className="w-full flex items-center gap-2 p-3 rounded-xl dark:border dark:border-dashed dark:border-cyan-400/18 dark:text-cyan-400 dark:hover:bg-cyan-400/6 border border-dashed border-blue-200 text-blue-600 hover:bg-blue-50 text-xs transition-all active:scale-95 disabled:opacity-50">
            {pdfLoading ? <div className="w-3 h-3 border border-current border-t-transparent rounded-full animate-spin" /> : <Upload size={12} />}
            {pdfLoading ? "Reading file..." : pdfName ? `📄 ${pdfName.slice(0, 18)}…` : "Upload PDF / Notes"}
          </button>
          {pdfContext && (
            <button onClick={() => { setPdfContext(null); setPdfName(null); }}
              className="w-full mt-1.5 text-[10px] dark:text-red-400/60 text-red-400 hover:dark:text-red-400 transition-all text-center">
              ✕ Remove document
            </button>
          )}
        </div>

        <div className="mb-6">
          <p className="text-xs dark:text-gray-500 text-gray-400 mb-2 font-orbitron tracking-wider">QUICK TOPICS</p>
          <div className="space-y-1">
            {suggestions.map(s => (
              <button key={s} onClick={() => setInput(s)}
                className="w-full text-left p-2.5 rounded-lg text-xs dark:text-gray-400 text-gray-600 dark:hover:bg-white/5 hover:bg-gray-100 dark:hover:text-white hover:text-gray-900 transition-all"
              >{s}</button>
            ))}
          </div>
        </div>

        <div className="mb-6">
          <p className="text-xs dark:text-gray-500 text-gray-400 mb-2 font-orbitron tracking-wider">RELATED VIDEOS</p>
          <div className="space-y-2">
            {tutorVideoRecs.map(v => (
              <div key={v.title} className="flex items-start gap-2 p-2.5 rounded-xl dark:bg-white/3 bg-gray-50 cursor-pointer hover:dark:bg-white/6 hover:bg-gray-100 transition-all group">
                <div className="w-7 h-7 rounded-lg dark:bg-red-500/14 bg-red-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Play size={10} className="dark:text-red-400 text-red-600 ml-0.5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-medium dark:text-gray-200 text-gray-700 leading-snug line-clamp-2">{v.title}</p>
                  <p className="text-[9px] dark:text-gray-500 text-gray-400 mt-0.5">{v.channel} · {v.duration}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-auto space-y-2.5">
          <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider">NEURAL CONTEXT</p>
          {[
            { label: "Active Topics", value: "3" },
            { label: "Session Score", value: "94%" },
            { label: "Learning Velocity", value: "+22%" },
          ].map(c => (
            <div key={c.label} className="flex justify-between items-center">
              <span className="text-xs dark:text-gray-400 text-gray-500">{c.label}</span>
              <span className="text-xs font-bold font-orbitron dark:text-cyan-400 text-blue-600">{c.value}</span>
            </div>
          ))}
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0">
        <div className="px-5 py-3.5 dark:border-b dark:border-cyan-400/8 border-b border-gray-200 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl dark:bg-cyan-400/15 dark:border dark:border-cyan-400/28 bg-blue-100 flex items-center justify-center">
              <Brain size={17} className="dark:text-cyan-400 text-blue-600" />
            </div>
            <div>
              <p className="text-sm font-semibold dark:text-white text-gray-900">NeuroAI Tutor</p>
              <p className="text-xs text-green-400 flex items-center gap-1 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block neon-pulse" />
                Online · {level === "beginner" ? "Beginner Mode" : "Advanced Mode"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs dark:text-gray-500 text-gray-400">
            <Cpu size={11} className="dark:text-cyan-400 text-blue-500" />Neural Processing Active
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-hide px-5 py-5 space-y-4">
          {messages.map((msg, i) => (
            <div key={i} className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              {msg.role === "ai" && (
                <div className="w-7 h-7 rounded-lg dark:bg-cyan-400/15 bg-blue-100 flex items-center justify-center flex-shrink-0 mt-1">
                  <Brain size={13} className="dark:text-cyan-400 text-blue-600" />
                </div>
              )}
              <div className={`max-w-lg rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                msg.role === "user"
                  ? "dark:bg-red-500/15 dark:border dark:border-red-500/20 dark:text-white bg-blue-600 text-white"
                  : "card dark:text-gray-200 text-gray-800"
              }`}>
                {msg.text}
              </div>
            </div>
          ))}
          {loading && messages[messages.length - 1]?.text === "" && (
            <div className="flex gap-3">
              <div className="w-7 h-7 rounded-lg dark:bg-cyan-400/15 bg-blue-100 flex items-center justify-center flex-shrink-0">
                <Brain size={13} className="dark:text-cyan-400 text-blue-600" />
              </div>
              <div className="card rounded-2xl px-4 py-3 flex items-center gap-1.5 h-11">
                {[0, 300, 600].map(d => (
                  <span key={d} className="w-1.5 h-1.5 rounded-full dark:bg-cyan-400 bg-blue-400 neon-pulse" style={{ animationDelay: `${d}ms` }} />
                ))}
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="px-5 py-4 dark:border-t dark:border-cyan-400/8 border-t border-gray-200 flex-shrink-0">
          <div className="flex gap-3">
            <input
              type="text" value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && sendMessage()}
              placeholder="Ask anything… e.g., 'Explain quantum computing'"
              className="flex-1 dark:bg-white/5 bg-gray-50 rounded-xl px-4 py-3 text-sm dark:text-white text-gray-900 dark:placeholder-gray-600 placeholder-gray-400 dark:border dark:border-cyan-400/14 border border-gray-200 focus:outline-none dark:focus:border-cyan-400/38 focus:border-blue-400 transition-all"
            />
            <button onClick={loading ? () => { abortRef.current?.abort(); setLoading(false); } : sendMessage}
              className="w-11 h-11 rounded-xl dark:bg-cyan-400/18 dark:border dark:border-cyan-400/28 dark:hover:bg-cyan-400/28 bg-blue-600 hover:bg-blue-700 flex items-center justify-center dark:text-cyan-400 text-white transition-all active:scale-90 cyber-glow flex-shrink-0"
            >
              {loading ? <div className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" /> : <Send size={14} />}
            </button>
          </div>
          <div className="flex gap-2 mt-3 flex-wrap">
            {["Explain with analogy", "Give me examples", "Make it simpler", "Deep dive mode"].map(chip => (
              <button key={chip} onClick={() => setInput(chip)}
                className="px-3 py-1 rounded-full text-xs dark:bg-white/5 dark:text-gray-400 dark:border dark:border-white/8 bg-gray-100 text-gray-600 border border-gray-200 hover:dark:bg-cyan-400/10 hover:dark:text-cyan-400 hover:bg-blue-50 hover:text-blue-600 transition-all"
              >{chip}</button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}

function AdaptiveQuiz({ setPage }: { setPage: (p: Page) => void }) {
  type Phase = "lobby" | "generating" | "quiz" | "results";

  const [phase, setPhase]     = useState<Phase>("lobby");
  const [current, setCurrent] = useState(0);
  const [activeQ, setActiveQ] = useState(questions);
  const [answers, setAnswers] = useState<(number | null)[]>(Array(questions.length).fill(null));
  const [flagged, setFlagged] = useState<Set<number>>(new Set());
  const [timeLeft, setTimeLeft] = useState(questions.length * 90);
  const [openExps, setOpenExps] = useState<Set<number>>(new Set());
  const [expMode, setExpMode]   = useState<"simple" | "advanced">("simple");
  const [genError, setGenError] = useState<string | null>(null);
  const timeTakenRef = useRef(0);

  // Lobby filter state
  const [selTopics, setSelTopics] = useState<Set<string>>(new Set());
  const [selDiff,   setSelDiff]   = useState<Set<string>>(new Set());

  const TOTAL_SECS = activeQ.length * 90;

  // Timer — only ticks in quiz phase
  useEffect(() => {
    if (phase !== "quiz") return;
    const id = setInterval(() => setTimeLeft(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Auto-submit on timeout
  useEffect(() => {
    if (phase === "quiz" && timeLeft === 0) { timeTakenRef.current = TOTAL_SECS; setPhase("results"); }
  }, [timeLeft, phase, TOTAL_SECS]);

  const q            = activeQ[current];
  const answeredCount = answers.filter(a => a !== null).length;
  const score        = answers.filter((a, i) => a === activeQ[i].correct).length;
  const scorePct     = Math.round((score / activeQ.length) * 100);
  const timerMins    = String(Math.floor(timeLeft / 60)).padStart(2, "0");
  const timerSecs    = String(timeLeft % 60).padStart(2, "0");
  const urgent       = timeLeft < 60;

  // Per-topic accuracy for results
  const byTopic: Record<string, { total: number; correct: number }> = {};
  activeQ.forEach((qq, i) => {
    if (!byTopic[qq.topic]) byTopic[qq.topic] = { total: 0, correct: 0 };
    byTopic[qq.topic].total++;
    if (answers[i] === qq.correct) byTopic[qq.topic].correct++;
  });

  const diffCls: Record<string, string> = {
    Easy:   "dark:text-green-400 dark:bg-green-500/12 dark:border-green-500/25 text-green-700 bg-green-50 border-green-200",
    Medium: "dark:text-yellow-400 dark:bg-yellow-500/12 dark:border-yellow-500/25 text-yellow-700 bg-yellow-50 border-yellow-200",
    Hard:   "dark:text-red-400 dark:bg-red-500/12 dark:border-red-500/25 text-red-700 bg-red-50 border-red-200",
  };

  async function startQuiz() {
    setPhase("generating");
    setGenError(null);
    const topicsList = selTopics.size > 0 ? [...selTopics].join(", ") : "Data Structures, Algorithms, OOP, Operating Systems, Computer Networks, Database Systems";
    const diffList   = selDiff.size   > 0 ? [...selDiff].join(", ")   : "Easy, Medium, Hard";
    const prompt = `Generate exactly 10 multiple-choice quiz questions for a computer science student.
Topics: ${topicsList}
Difficulty: ${diffList}

Return ONLY a valid JSON array (no markdown, no extra text) in this exact format:
[
  {
    "id": 1,
    "q": "Question text here?",
    "opts": ["Option A", "Option B", "Option C", "Option D"],
    "correct": 0,
    "diff": "Medium",
    "topic": "Data Structures",
    "explanation": {
      "simple": "Simple explanation for beginners",
      "advanced": "Technical in-depth explanation",
      "concept": "Core concept name"
    }
  }
]
Make all questions unique, factually correct, and different each time. Vary topics and difficulties evenly.`;

    try {
      const raw = await geminiCall(prompt);
      const jsonStr = raw.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      const parsed = JSON.parse(jsonStr);
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("Invalid response");
      setActiveQ(parsed);
      setAnswers(Array(parsed.length).fill(null));
      setFlagged(new Set());
      setTimeLeft(parsed.length * 90);
      setCurrent(0);
      setPhase("quiz");
    } catch {
      setGenError("Failed to generate questions. Using built-in questions instead.");
      const fallback = questions.filter(q =>
        (selTopics.size === 0 || selTopics.has(q.topic)) &&
        (selDiff.size === 0   || selDiff.has(q.diff))
      );
      const f = fallback.length > 0 ? fallback : questions;
      setActiveQ(f);
      setAnswers(Array(f.length).fill(null));
      setFlagged(new Set());
      setTimeLeft(f.length * 90);
      setCurrent(0);
      setPhase("quiz");
    }
  }

  function submitQuiz() {
    timeTakenRef.current = TOTAL_SECS - timeLeft;
    setPhase("results");
  }

  function resetQuiz() {
    setPhase("lobby"); setCurrent(0);
    setActiveQ(questions);
    setAnswers(Array(questions.length).fill(null));
    setFlagged(new Set()); setTimeLeft(questions.length * 90);
    setOpenExps(new Set()); timeTakenRef.current = 0;
    setSelTopics(new Set()); setSelDiff(new Set());
    setGenError(null);
  }

  // ── GENERATING ─────────────────────────────────────────────────────────────
  if (phase === "generating") return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff] flex items-center justify-center">
      <div className="text-center">
        <div className="relative w-20 h-20 mx-auto mb-6">
          <div className="absolute inset-0 rounded-full border-2 dark:border-cyan-400/20 border-blue-200 animate-ping" />
          <div className="absolute inset-2 rounded-full border-2 dark:border-cyan-400/40 border-blue-400 border-t-transparent animate-spin" />
          <div className="absolute inset-0 flex items-center justify-center">
            <Brain size={24} className="dark:text-cyan-400 text-blue-600" />
          </div>
        </div>
        <p className="font-orbitron text-lg font-bold dark:text-white text-gray-900 mb-2">Generating AI Questions</p>
        <p className="text-sm dark:text-gray-400 text-gray-500">Creating unique questions tailored to your selection…</p>
        <div className="flex items-center justify-center gap-1.5 mt-4">
          {[0, 200, 400].map(d => (
            <span key={d} className="w-1.5 h-1.5 rounded-full dark:bg-cyan-400 bg-blue-500 neon-pulse" style={{ animationDelay: `${d}ms` }} />
          ))}
        </div>
      </div>
    </div>
  );

  // ── LOBBY ──────────────────────────────────────────────────────────────────
  if (phase === "lobby") {
    const allTopics   = [...new Set(questions.map(qq => qq.topic))];
    const allDiffs    = ["Easy", "Medium", "Hard"];
    const previewQ    = questions.filter(q =>
      (selTopics.size === 0 || selTopics.has(q.topic)) &&
      (selDiff.size === 0   || selDiff.has(q.diff))
    );
    const diffCounts  = previewQ.reduce((a, qq) => { a[qq.diff] = (a[qq.diff] ?? 0) + 1; return a; }, {} as Record<string, number>);

    function toggleTopic(t: string) {
      setSelTopics(prev => { const n = new Set(prev); n.has(t) ? n.delete(t) : n.add(t); return n; });
    }
    function toggleDiff(d: string) {
      setSelDiff(prev => { const n = new Set(prev); n.has(d) ? n.delete(d) : n.add(d); return n; });
    }

    return (
      <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full dark:bg-cyan-400/8 dark:border dark:border-cyan-400/20 bg-blue-50 border border-blue-200 text-xs font-orbitron font-medium dark:text-cyan-400 text-blue-600 mb-5 tracking-widest">
              <Sparkles size={10} />ADAPTIVE AI QUIZ
            </div>
            <h1 className="font-playfair text-3xl dark:text-white text-gray-900 mb-2">Computer Science</h1>
            <p className="text-sm dark:text-gray-500 text-gray-400">AI-generated · Difficulty adapts · AI explanations after submission</p>
          </div>

          {/* Topic filter */}
          <div className="card p-4 mb-4">
            <div className="flex items-center gap-2 mb-3">
              <Filter size={12} className="dark:text-cyan-400 text-blue-600" />
              <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider">Filter by Topic</p>
              {selTopics.size > 0 && <button onClick={() => setSelTopics(new Set())} className="ml-auto text-xs dark:text-gray-500 text-gray-400 hover:dark:text-red-400 hover:text-red-500 transition-colors">Clear</button>}
            </div>
            <div className="flex flex-wrap gap-2">
              {allTopics.map(t => (
                <button key={t} onClick={() => toggleTopic(t)}
                  className={`px-3 py-1.5 rounded-full text-xs border transition-all font-medium ${
                    selTopics.has(t)
                      ? "dark:bg-cyan-400/18 dark:border-cyan-400/35 dark:text-cyan-400 bg-blue-100 border-blue-400 text-blue-700"
                      : "dark:bg-white/4 dark:border-white/10 dark:text-gray-400 bg-gray-100 border-gray-200 text-gray-500 hover:dark:bg-white/8 hover:bg-gray-200"
                  }`}>{t}</button>
              ))}
            </div>
          </div>

          {/* Difficulty filter */}
          <div className="card p-4 mb-4">
            <div className="flex items-center gap-2 mb-3">
              <Target size={12} className="dark:text-cyan-400 text-blue-600" />
              <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider">Filter by Difficulty</p>
              {selDiff.size > 0 && <button onClick={() => setSelDiff(new Set())} className="ml-auto text-xs dark:text-gray-500 text-gray-400 hover:dark:text-red-400 hover:text-red-500 transition-colors">Clear</button>}
            </div>
            <div className="flex gap-3">
              {[{ l: "Easy", c: "#4ade80", bg: "dark:bg-green-500/12 bg-green-50 dark:border-green-500/25 border-green-200", act: "dark:bg-green-500/25 dark:border-green-400/50 bg-green-200 border-green-400" },
                { l: "Medium", c: "#facc15", bg: "dark:bg-yellow-500/12 bg-yellow-50 dark:border-yellow-500/25 border-yellow-200", act: "dark:bg-yellow-500/25 dark:border-yellow-400/50 bg-yellow-200 border-yellow-400" },
                { l: "Hard",   c: "#f87171", bg: "dark:bg-red-500/12 bg-red-50 dark:border-red-500/25 border-red-200",         act: "dark:bg-red-500/28 dark:border-red-400/55 bg-red-200 border-red-400" }].map(d => (
                <button key={d.l} onClick={() => toggleDiff(d.l)}
                  className={`flex-1 rounded-xl p-3 text-center border transition-all ${selDiff.has(d.l) ? d.act : d.bg}`}>
                  <p className="font-orbitron font-bold text-xl" style={{ color: d.c }}>{diffCounts[d.l] ?? 0}</p>
                  <p className="text-xs dark:text-gray-500 text-gray-400 mt-0.5">{d.l}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Preview count */}
          <div className={`flex items-center justify-between px-4 py-3 rounded-2xl mb-4 border transition-all ${
            previewQ.length === 0
              ? "dark:bg-red-500/8 dark:border-red-500/18 bg-red-50 border-red-100"
              : "dark:bg-cyan-400/6 dark:border-cyan-400/15 bg-blue-50 border-blue-100"
          }`}>
            <div className="flex items-center gap-2">
              <BookOpen size={12} className={previewQ.length === 0 ? "dark:text-red-400 text-red-500" : "dark:text-cyan-400 text-blue-600"} />
              <span className="text-xs dark:text-gray-400 text-gray-500">
                {previewQ.length === 0
                  ? "No questions match — all filters cleared at start"
                  : <><span className={`font-bold ${previewQ.length === questions.length ? "dark:text-cyan-300 text-blue-700" : "dark:text-cyan-300 text-blue-700"}`}>{previewQ.length}</span> question{previewQ.length !== 1 ? "s" : ""} selected</>
                }
              </span>
            </div>
            <span className="font-orbitron text-xs dark:text-gray-500 text-gray-400">{Math.round(previewQ.length * 90 / 60)}m limit</span>
          </div>

          <div className="dark:bg-cyan-400/5 dark:border dark:border-cyan-400/12 bg-blue-50 border border-blue-100 rounded-2xl p-4 mb-6">
            <p className="text-xs font-semibold dark:text-cyan-400 text-blue-700 mb-2 flex items-center gap-1.5"><AlertTriangle size={11} />Exam Rules</p>
            {["Timer starts only when you click Start Quiz", "Navigate freely — skip and return to any question", "Flag uncertain questions to revisit before submitting", "One final Submit — no per-question submission", "AI generates explanations for every answer after submission"].map(r => (
              <p key={r} className="text-xs dark:text-gray-400 text-gray-500 flex items-start gap-2 mb-1"><span className="dark:text-cyan-400 text-blue-500 flex-shrink-0 mt-0.5">›</span>{r}</p>
            ))}
          </div>

          <button onClick={startQuiz}
            className="w-full py-5 rounded-2xl font-orbitron font-bold text-sm tracking-widest cyber-glow dark:bg-gradient-to-r dark:from-cyan-500/18 dark:to-blue-600/18 dark:border dark:border-cyan-400/28 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 dark:hover:from-cyan-500/26 transition-all active:scale-95 flex items-center justify-center gap-3"
          ><Sparkles size={16} />GENERATE &amp; START QUIZ · 10 AI Questions</button>
        </div>
      </div>
    );
  }

  // ── QUIZ ───────────────────────────────────────────────────────────────────
  if (phase === "quiz") {
    return (
      <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff] flex flex-col">

        {/* Sticky top bar */}
        <div className="sticky top-16 z-30 dark:bg-[#050508]/96 bg-[#f8faff]/96 backdrop-blur-xl border-b dark:border-cyan-400/8 border-gray-200 px-4 md:px-8 py-3 flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-1.5">
              <span className="text-xs dark:text-gray-500 text-gray-400 flex-shrink-0 font-orbitron">Q{current + 1}<span className="opacity-50">/{activeQ.length}</span></span>
              <div className="flex-1 flex gap-0.5">
                {activeQ.map((_, i) => (
                  <button key={i} onClick={() => setCurrent(i)}
                    className={`flex-1 h-1.5 rounded-full transition-all duration-300 ${
                      i === current ? "dark:bg-cyan-400 bg-blue-500 scale-y-150" :
                      flagged.has(i) ? "bg-orange-400" :
                      answers[i] !== null ? "dark:bg-cyan-400/60 bg-blue-400" :
                      "dark:bg-white/8 bg-gray-200"
                    }`} />
                ))}
              </div>
              <span className="text-xs dark:text-gray-500 text-gray-400 flex-shrink-0">{answeredCount}/{activeQ.length}</span>
            </div>
          </div>
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-orbitron font-bold text-sm flex-shrink-0 border transition-all ${
            urgent ? "dark:bg-red-500/15 dark:border-red-500/28 dark:text-red-400 bg-red-50 border-red-200 text-red-600 red-glow"
                   : "dark:bg-white/5 dark:border-white/10 border-gray-200 dark:text-white text-gray-800"
          }`}>
            <Clock size={12} className={urgent ? "" : "dark:text-cyan-400 text-blue-500"} />
            {timerMins}:{timerSecs}
          </div>
        </div>

        <div className="flex flex-1 min-h-0">
          {/* Question area */}
          <div className="flex-1 p-5 md:p-8 min-w-0 xl:max-w-3xl mx-auto xl:mx-0 xl:ml-auto w-full">
            <div className="flex items-center gap-2 mb-5 flex-wrap">
              <span className={`text-xs px-3 py-1 rounded-full border font-medium ${diffCls[q.diff]}`}>{q.diff}</span>
              <span className="text-xs dark:text-gray-500 text-gray-400 font-orbitron">{q.topic}</span>
              {flagged.has(current) && <span className="text-xs px-2.5 py-1 rounded-full bg-orange-400/15 border border-orange-400/28 text-orange-400 flex items-center gap-1"><Flag size={9} />Flagged</span>}
            </div>

            <div className="card p-6 md:p-8 mb-5">
              <p className="font-playfair text-lg md:text-xl dark:text-white text-gray-900 leading-relaxed mb-7">{q.q}</p>
              <div className="space-y-3">
                {q && q.opts.map((opt, i) => {
                  const sel = answers[current] === i;
                  return (
                    <button key={i}
                      onClick={() => { const n = [...answers]; n[current] = i; setAnswers(n); }}
                      className={`w-full text-left p-4 rounded-xl border text-sm transition-all duration-200 ${
                        sel ? "dark:bg-cyan-400/14 dark:border-cyan-400/40 dark:text-cyan-300 bg-blue-50 border-blue-400 text-blue-700"
                            : "dark:bg-white/3 dark:hover:bg-white/6 dark:border-white/8 dark:text-gray-200 hover:dark:border-white/18 bg-gray-50 hover:bg-gray-100 border-gray-200 text-gray-800"
                      }`}>
                      <span className="font-mono-jb mr-3 text-xs dark:text-gray-500 text-gray-400">{String.fromCharCode(65 + i)}</span>{opt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom controls */}
            <div className="flex items-center justify-between gap-3">
              <button onClick={() => setCurrent(c => Math.max(0, c - 1))} disabled={current === 0}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm dark:border dark:border-white/8 border border-gray-200 dark:text-gray-400 text-gray-500 hover:dark:text-white hover:text-gray-900 transition-all disabled:opacity-30">
                <ChevronLeft size={14} />Prev
              </button>
              <button onClick={() => { const n = new Set(flagged); n.has(current) ? n.delete(current) : n.add(current); setFlagged(n); }}
                className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-medium transition-all ${
                  flagged.has(current) ? "bg-orange-400/15 border border-orange-400/28 text-orange-400"
                                       : "dark:bg-white/4 dark:border dark:border-white/8 dark:text-gray-500 bg-gray-50 border border-gray-200 text-gray-400 hover:dark:text-orange-400 hover:text-orange-500"
                }`}>
                <Flag size={12} />{flagged.has(current) ? "Unflag" : "Flag"}
              </button>
              {current < activeQ.length - 1 ? (
                <button onClick={() => setCurrent(c => c + 1)}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm dark:bg-white/5 dark:border dark:border-white/10 dark:text-gray-300 bg-gray-100 border border-gray-200 text-gray-700 hover:dark:bg-white/10 hover:bg-gray-200 transition-all">
                  Next<ChevronRight size={14} />
                </button>
              ) : (
                <button onClick={submitQuiz}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-medium cyber-glow dark:bg-cyan-400/18 dark:border dark:border-cyan-400/30 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 transition-all">
                  <CheckCircle2 size={14} />Submit Quiz
                </button>
              )}
            </div>
          </div>

          {/* Navigator sidebar */}
          <aside className="hidden xl:flex flex-col w-[260px] flex-shrink-0 surface dark:border-l dark:border-cyan-400/8 border-l border-gray-200 p-5 overflow-y-auto scrollbar-hide">
            <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider mb-4">Navigator</p>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 mb-4">
              {[{ c: "dark:bg-cyan-400 bg-blue-500", l: "Answered" }, { c: "bg-orange-400", l: "Flagged" }, { c: "dark:bg-white/15 bg-gray-300", l: "Skipped" }].map(x => (
                <div key={x.l} className="flex items-center gap-1.5 text-xs dark:text-gray-500 text-gray-400">
                  <div className={`w-2.5 h-2.5 rounded-full ${x.c}`} />{x.l}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-1.5 mb-5">
              {activeQ.map((_, i) => {
                const ans = answers[i] !== null;
                const fl  = flagged.has(i);
                const cur = i === current;
                return (
                  <button key={i} onClick={() => setCurrent(i)}
                    className={`h-9 rounded-lg text-xs font-orbitron font-bold border transition-all ${
                      cur ? "dark:bg-cyan-400/22 dark:border-cyan-400/50 dark:text-cyan-400 bg-blue-100 border-blue-400 text-blue-700 ring-2 ring-offset-1 dark:ring-cyan-400/40 ring-blue-300 dark:ring-offset-[#050508] ring-offset-[#f8faff]"
                          : fl  ? "bg-orange-400/15 border-orange-400/35 text-orange-400"
                          : ans ? "dark:bg-cyan-400/15 dark:border-cyan-400/25 dark:text-cyan-400 bg-blue-50 border-blue-200 text-blue-600"
                                : "dark:bg-white/4 dark:border-white/8 dark:text-gray-500 bg-gray-50 border-gray-200 text-gray-400 hover:dark:bg-white/8"
                    }`}>
                    {i + 1}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 mb-5 dark:border-b dark:border-white/5 border-b border-gray-100 pb-4">
              {[{ l: "Answered", v: answeredCount, c: "dark:text-cyan-400 text-blue-600" }, { l: "Flagged", v: flagged.size, c: "text-orange-400" }, { l: "Remaining", v: activeQ.length - answeredCount, c: "dark:text-gray-400 text-gray-500" }].map(s => (
                <div key={s.l} className="flex justify-between">
                  <span className="text-xs dark:text-gray-400 text-gray-500">{s.l}</span>
                  <span className={`text-xs font-orbitron font-bold ${s.c}`}>{s.v}</span>
                </div>
              ))}
            </div>

            {flagged.size > 0 && (
              <div className="mb-5">
                <p className="text-xs text-orange-400 font-semibold mb-2 flex items-center gap-1.5"><Flag size={10} />Flagged</p>
                {[...flagged].sort((a, b) => a - b).map(i => (
                  <button key={i} onClick={() => setCurrent(i)}
                    className="w-full text-left text-xs dark:text-gray-400 text-gray-500 py-1.5 px-2 rounded-lg hover:dark:bg-white/5 hover:bg-gray-50 transition-colors truncate block">
                    <span className="text-orange-400 font-orbitron mr-1.5">Q{i + 1}</span>{activeQ[i].q.slice(0, 38)}…
                  </button>
                ))}
              </div>
            )}

            <div className="mt-auto pt-4">
              {answeredCount < activeQ.length && <p className="text-[10px] dark:text-gray-600 text-gray-400 text-center mb-2">{activeQ.length - answeredCount} unanswered</p>}
              <button onClick={submitQuiz}
                className="w-full py-3 rounded-xl font-semibold text-xs cyber-glow dark:bg-gradient-to-r dark:from-cyan-500/18 dark:to-blue-500/18 dark:border dark:border-cyan-400/28 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 dark:hover:from-cyan-500/26 transition-all flex items-center justify-center gap-2 font-orbitron tracking-wider">
                <CheckCircle2 size={13} />SUBMIT QUIZ
              </button>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ── RESULTS ────────────────────────────────────────────────────────────────
  const grade      = scorePct >= 90 ? "A+" : scorePct >= 80 ? "A" : scorePct >= 70 ? "B" : scorePct >= 60 ? "C" : "F";
  const gradeColor = scorePct >= 80 ? "dark:text-cyan-400 text-blue-600" : scorePct >= 60 ? "dark:text-yellow-400 text-yellow-600" : "dark:text-red-400 text-red-600";
  const weakTopics = Object.entries(byTopic).filter(([, v]) => v.correct / v.total < 0.6).map(([t]) => t);
  const strongTopics = Object.entries(byTopic).filter(([, v]) => v.correct / v.total >= 0.8).map(([t]) => t);
  const skipped    = answers.filter(a => a === null).length;
  const wrong      = activeQ.length - score - skipped;
  const tt         = timeTakenRef.current;

  return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff]">
      <div className="max-w-4xl mx-auto px-4 py-10">

        {/* Score hero */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full dark:bg-white/5 dark:border dark:border-white/10 bg-gray-100 border border-gray-200 text-xs font-orbitron dark:text-gray-400 text-gray-500 mb-5 tracking-widest">
            <BadgeCheck size={10} />QUIZ COMPLETE
          </div>
          <div className={`font-orbitron text-8xl font-black mb-2 ${gradeColor}`}>{scorePct}%</div>
          <p className="font-playfair text-2xl dark:text-white text-gray-900 mb-1">
            {scorePct >= 80 ? "Excellent Performance!" : scorePct >= 60 ? "Good Effort — Keep Going" : "Needs Focused Revision"}
          </p>
          <p className="text-sm dark:text-gray-500 text-gray-400">Grade {grade} · {score}/{activeQ.length} correct</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {[
            { l: "Correct",    v: score.toString(),                          c: "cyan" },
            { l: "Wrong",      v: wrong.toString(),                          c: "red"  },
            { l: "Skipped",    v: skipped.toString(),                        c: "gray" },
            { l: "Time Taken", v: `${Math.floor(tt / 60)}m ${tt % 60}s`,    c: "gray" },
          ].map(s => (
            <div key={s.l} className="card p-4 text-center">
              <p className={`font-orbitron font-bold text-2xl mb-0.5 ${s.c === "cyan" ? "dark:text-cyan-400 text-blue-600" : s.c === "red" ? "dark:text-red-400 text-red-600" : "dark:text-white text-gray-900"}`}>{s.v}</p>
              <p className="text-xs dark:text-gray-500 text-gray-400">{s.l}</p>
            </div>
          ))}
        </div>

        {/* Topic performance */}
        <div className="card p-5 mb-5">
          <h3 className="text-sm font-semibold dark:text-white text-gray-900 mb-4 flex items-center gap-2">
            <BarChart3 size={14} className="dark:text-cyan-400 text-blue-600" />Topic Performance
          </h3>
          <div className="space-y-3">
            {Object.entries(byTopic).map(([topic, { total, correct }]) => {
              const pct = Math.round((correct / total) * 100);
              const bar = pct >= 80 ? "#4ade80" : pct >= 60 ? "#facc15" : "#f87171";
              return (
                <div key={topic}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs dark:text-gray-300 text-gray-600">{topic}</span>
                    <span className="text-xs font-orbitron font-bold" style={{ color: bar }}>{pct}% · {correct}/{total}</span>
                  </div>
                  <div className="h-1.5 rounded-full dark:bg-white/6 bg-gray-100 overflow-hidden">
                    <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: bar }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* AI Recommendations */}
        {(weakTopics.length > 0 || flagged.size > 0) && (
          <div className="card p-5 mb-5">
            <h3 className="text-sm font-semibold dark:text-white text-gray-900 mb-1 flex items-center gap-2">
              <Lightbulb size={14} className="dark:text-cyan-400 text-blue-600" />AI Study Roadmap
            </h3>
            <p className="text-xs dark:text-gray-500 text-gray-400 mb-4">Personalized recommendations based on your performance</p>
            <div className="space-y-2">
              {weakTopics.map(t => (
                <div key={t} className="flex items-start gap-3 p-3 rounded-xl dark:bg-red-500/6 dark:border dark:border-red-500/15 bg-red-50 border border-red-100">
                  <TrendingDown size={13} className="dark:text-red-400 text-red-500 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold dark:text-red-300 text-red-700 mb-0.5">Weak: {t}</p>
                    <p className="text-xs dark:text-gray-400 text-gray-500">Review fundamentals and solve 5–10 targeted problems this week</p>
                  </div>
                </div>
              ))}
              {flagged.size > 0 && (
                <div className="flex items-start gap-3 p-3 rounded-xl dark:bg-orange-500/6 dark:border dark:border-orange-500/15 bg-orange-50 border border-orange-100">
                  <Flag size={13} className="text-orange-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-orange-400 mb-0.5">{flagged.size} Flagged Question{flagged.size > 1 ? "s" : ""}</p>
                    <p className="text-xs dark:text-gray-400 text-gray-500">Re-read the AI explanations below for your flagged questions</p>
                  </div>
                </div>
              )}
              {strongTopics.length > 0 && (
                <div className="flex items-start gap-3 p-3 rounded-xl dark:bg-green-500/6 dark:border dark:border-green-500/15 bg-green-50 border border-green-100">
                  <CheckCircle2 size={13} className="dark:text-green-400 text-green-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold dark:text-green-300 text-green-700 mb-0.5">Strong: {strongTopics.join(", ")}</p>
                    <p className="text-xs dark:text-gray-400 text-gray-500">Maintain with weekly revision — don't let these slip before exams</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Explanation mode toggle */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold dark:text-white text-gray-900 flex items-center gap-2">
            <Sparkles size={14} className="dark:text-cyan-400 text-blue-600" />AI Explanations
          </h3>
          <div className="flex items-center gap-1 p-1 rounded-xl dark:bg-white/5 bg-gray-100">
            {(["simple", "advanced"] as const).map(m => (
              <button key={m} onClick={() => setExpMode(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all capitalize ${
                  expMode === m ? "dark:bg-cyan-400/18 dark:text-cyan-400 dark:border dark:border-cyan-400/25 bg-white text-blue-600 border border-blue-200 shadow-sm"
                               : "dark:text-gray-500 text-gray-400 hover:dark:text-gray-300"
                }`}>{m}</button>
            ))}
          </div>
        </div>

        {/* Video recommendations for weak topics */}
        {weakTopics.length > 0 && (
          <div className="card p-5 mb-5">
            <h3 className="text-sm font-semibold dark:text-white text-gray-900 mb-1 flex items-center gap-2">
              <Video size={14} className="dark:text-red-400 text-red-500" />Recommended Videos
            </h3>
            <p className="text-xs dark:text-gray-500 text-gray-400 mb-4">Watch these to strengthen your weak areas before your next attempt</p>
            <div className="space-y-2">
              {weakTopics.flatMap(t => (videoRecs[t] ?? []).slice(0, 1).map(v => ({ ...v, topic: t }))).slice(0, 4).map((v, i) => (
                <div key={i} className="flex items-center gap-3 p-3 rounded-xl dark:bg-white/3 bg-gray-50 border dark:border-white/6 border-gray-100 group cursor-pointer hover:dark:bg-white/6 hover:bg-gray-100 transition-all">
                  <div className="w-10 h-10 rounded-xl dark:bg-red-500/15 bg-red-100 flex items-center justify-center flex-shrink-0">
                    <Play size={14} className="dark:text-red-400 text-red-600 ml-0.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium dark:text-white text-gray-900 truncate">{v.title}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-[10px] dark:text-gray-500 text-gray-400">{v.channel}</span>
                      <span className="text-[10px] dark:text-gray-600 text-gray-300">·</span>
                      <span className="text-[10px] dark:text-gray-500 text-gray-400">{v.views} views</span>
                    </div>
                  </div>
                  <div className="flex-shrink-0 flex flex-col items-end gap-1">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full border font-medium ${diffCls[v.diff]}`}>{v.diff}</span>
                    <span className="text-[10px] font-mono-jb dark:text-gray-500 text-gray-400">{v.duration}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Per-question explanation cards */}
        <div className="space-y-3 mb-8">
          {activeQ.map((qq, i) => {
            const ua      = answers[i];
            const correct = ua === qq.correct;
            const skp     = ua === null;
            const isOpen  = openExps.has(i);
            return (
              <div key={qq.id} className={`rounded-2xl border transition-all ${
                correct ? "dark:border-green-500/20 border-green-200 dark:bg-green-500/4 bg-green-50/40"
                : skp   ? "dark:border-white/8 border-gray-200"
                        : "dark:border-red-500/22 border-red-200 dark:bg-red-500/4 bg-red-50/40"
              }`}>
                <button onClick={() => setOpenExps(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; })}
                  className="w-full flex items-center gap-3 p-4 text-left">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${correct ? "dark:bg-green-500/20 bg-green-100" : skp ? "dark:bg-white/6 bg-gray-100" : "dark:bg-red-500/18 bg-red-100"}`}>
                    {correct ? <CheckCircle2 size={13} className="dark:text-green-400 text-green-600" />
                    : skp    ? <HelpCircle   size={13} className="dark:text-gray-500 text-gray-400" />
                             : <X           size={13} className="dark:text-red-400 text-red-500" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium dark:text-white text-gray-900 truncate mb-0.5">Q{i + 1}: {qq.q}</p>
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-full border ${diffCls[qq.diff]}`}>{qq.diff}</span>
                      <span className="text-[10px] dark:text-gray-500 text-gray-400">{qq.topic}</span>
                      {flagged.has(i) && <span className="text-[10px] text-orange-400 flex items-center gap-0.5"><Flag size={8} />Flagged</span>}
                    </div>
                  </div>
                  <ChevronDown size={13} className={`dark:text-gray-500 text-gray-400 flex-shrink-0 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 space-y-3">
                    <div className="flex gap-2 flex-wrap">
                      {!skp && (
                        <div className={`flex-1 p-3 rounded-xl text-xs border ${correct ? "dark:bg-green-500/12 dark:border-green-500/20 bg-green-50 border-green-200" : "dark:bg-red-500/12 dark:border-red-500/22 bg-red-50 border-red-200"}`}>
                          <p className="dark:text-gray-400 text-gray-500 mb-1">Your Answer</p>
                          <p className={`font-medium ${correct ? "dark:text-green-300 text-green-700" : "dark:text-red-300 text-red-700"}`}>{qq.opts[ua!]}</p>
                        </div>
                      )}
                      <div className="flex-1 p-3 rounded-xl text-xs dark:bg-green-500/12 dark:border dark:border-green-500/20 bg-green-50 border border-green-200">
                        <p className="dark:text-gray-400 text-gray-500 mb-1">Correct Answer</p>
                        <p className="font-medium dark:text-green-300 text-green-700">{qq.opts[qq.correct]}</p>
                      </div>
                    </div>
                    <div className="dark:bg-white/3 bg-gray-50 rounded-xl p-4 border dark:border-white/6 border-gray-100">
                      <div className="flex items-center gap-2 mb-2">
                        <Cpu size={11} className="dark:text-cyan-400 text-blue-600" />
                        <span className="text-[10px] font-orbitron font-bold dark:text-cyan-400 text-blue-600 uppercase tracking-wider">{qq.explanation.concept}</span>
                      </div>
                      <p className="text-xs dark:text-gray-300 text-gray-600 leading-relaxed">{expMode === "simple" ? qq.explanation.simple : qq.explanation.advanced}</p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex gap-3">
          <button onClick={resetQuiz}
            className="flex-1 py-3.5 rounded-2xl text-sm font-medium dark:bg-white/5 dark:border dark:border-white/10 dark:text-gray-300 bg-gray-100 border border-gray-200 text-gray-700 hover:dark:bg-white/10 hover:bg-gray-200 transition-all flex items-center justify-center gap-2">
            <RotateCcw size={14} />Try Again
          </button>
          <button onClick={() => setPage("dashboard")}
            className="flex-1 py-3.5 rounded-2xl text-sm font-semibold cyber-glow dark:bg-gradient-to-r dark:from-cyan-500/18 dark:to-blue-500/18 dark:border dark:border-cyan-400/28 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 transition-all flex items-center justify-center gap-2">
            <BarChart3 size={14} />Dashboard
          </button>
        </div>
      </div>
    </div>
  );
}

interface ExamQuestion { id: number; q: string; opts: string[]; correct: number; topic: string; diff: string; }

function ExamVault() {
  const [phase, setPhase] = useState<"locked" | "entering" | "verifying" | "active" | "generating" | "exam" | "submitted">("locked");
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const [countdown, setCountdown] = useState(3 * 3600 + 24 * 60 + 18);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const [examQs, setExamQs] = useState<ExamQuestion[]>([]);
  const [examAnswers, setExamAnswers] = useState<(number | null)[]>([]);
  const [examCurrent, setExamCurrent] = useState(0);
  const [examTimer, setExamTimer] = useState(3 * 3600);
  const [examGenError, setExamGenError] = useState<string | null>(null);
  const examTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const t = setInterval(() => setCountdown(p => Math.max(0, p - 1)), 1000);
    return () => clearInterval(t);
  }, []);

  const h = Math.floor(countdown / 3600);
  const m = Math.floor((countdown % 3600) / 60);
  const s = countdown % 60;

  function handleCodeInput(idx: number, val: string) {
    if (val.length > 1) return;
    const nc = [...code]; nc[idx] = val.toUpperCase(); setCode(nc);
    if (val && idx < 5) refs.current[idx + 1]?.focus();
  }

  function handleVerify() {
    setPhase("verifying");
    setTimeout(() => setPhase("active"), 2600);
  }

  async function startExam() {
    setPhase("generating");
    setExamGenError(null);
    const prompt = `Generate exactly 10 exam-style multiple-choice questions for a Computer Science final examination.
Mix topics: Data Structures, Algorithms, Operating Systems, Computer Networks, Database Systems, OOP, Distributed Systems.
Make them challenging (mix of Medium and Hard difficulty).

Return ONLY a valid JSON array (no markdown, no extra text):
[
  {
    "id": 1,
    "q": "Question text?",
    "opts": ["A", "B", "C", "D"],
    "correct": 0,
    "topic": "Topic name",
    "diff": "Hard"
  }
]
Questions must be unique, factually correct, exam-appropriate, and different each time.`;
    try {
      const raw = await geminiCall(prompt);
      const jsonStr = raw.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      const parsed: ExamQuestion[] = JSON.parse(jsonStr);
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("invalid");
      setExamQs(parsed);
      setExamAnswers(Array(parsed.length).fill(null));
      setExamCurrent(0);
      setExamTimer(3 * 3600);
      examTimerRef.current = setInterval(() => setExamTimer(t => Math.max(0, t - 1)), 1000);
      setPhase("exam");
    } catch {
      setExamGenError("Could not generate exam. Retrying with built-in questions.");
      setTimeout(() => startExam(), 2000);
    }
  }

  function submitExam() {
    if (examTimerRef.current) clearInterval(examTimerRef.current);
    setPhase("submitted");
  }

  const termLines = [
    "> Initializing secure examination environment...",
    "> Loading blockchain verification protocol...",
    ">> Connecting to Stellar mainnet node...",
    ">> Verifying paper hash: 7a3f9b2c8e1d...",
    "> Encryption integrity: CONFIRMED",
    ">> Tamper detection: ACTIVE",
    "> Examination vault: SECURED",
    `> Time until release: ${h}h ${String(m).padStart(2,"0")}m ${String(s).padStart(2,"0")}s`,
  ];

  return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-gray-950 relative overflow-hidden">
      <div className="exam-scan absolute inset-0 pointer-events-none z-0" />
      <div className="absolute inset-0 bg-grid opacity-60 pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full bg-red-500/4 blur-3xl pointer-events-none" />
      <div className="absolute top-0 right-0 w-96 h-96 rounded-full bg-cyan-500/3 blur-3xl pointer-events-none" />

      <div className="relative z-10 flex flex-col items-center justify-center min-h-[calc(100vh-64px)] px-5 py-12">
        <div className="text-center mb-10">
          <div className="flex items-center justify-center gap-3 mb-4">
            <div className="flex-1 max-w-16 h-px bg-red-500/35" />
            <span className="font-orbitron text-xs tracking-[0.45em] text-red-500 neon-pulse">SECURE EXAMINATION VAULT</span>
            <div className="flex-1 max-w-16 h-px bg-red-500/35" />
          </div>
          <p className="font-playfair text-3xl text-white">
            {phase === "active" ? "Examination Mode" : "Vault Access Required"}
          </p>
          <p className="text-sm text-gray-500 mt-2 font-mono-jb">
            {phase === "active" ? "ACTIVATED — Good luck, Arjun Sharma." : "Biometric + access code verification required"}
          </p>
        </div>

        {phase !== "active" && (
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Exam info */}
            <div className="card p-6" style={{ borderColor: "rgba(255,23,68,.14)" }}>
              <div className="flex items-center gap-2 mb-5">
                <FileText size={15} className="text-red-400" />
                <span className="text-sm font-medium text-white">Examination Paper</span>
              </div>
              <div className="space-y-4 mb-6">
                {[
                  { label: "Subject", val: "Computer Science — Final" },
                  { label: "Duration", val: "3 Hours" },
                  { label: "Total Marks", val: "100 Marks" },
                  { label: "Sections", val: "4 Sections, 50 Questions" },
                  { label: "Scheduled", val: "May 24, 2026 · 09:00 AM" },
                ].map(item => (
                  <div key={item.label}>
                    <p className="text-xs text-gray-500 mb-0.5">{item.label}</p>
                    <p className="text-sm text-white font-medium">{item.val}</p>
                  </div>
                ))}
              </div>
              <div className="p-3 rounded-xl bg-cyan-500/5 border border-cyan-500/18 mb-5">
                <div className="flex items-center gap-2 mb-1.5">
                  <Database size={11} className="text-cyan-400" />
                  <span className="text-xs text-cyan-400 font-orbitron">BLOCKCHAIN SECURED</span>
                </div>
                <p className="text-xs text-gray-500 font-mono-jb leading-relaxed">
                  Hash: 7a3f9b2c...4f6a<br />
                  Block: #18,492,801<br />
                  Chain: Stellar Mainnet
                </p>
              </div>
              <div className="flex justify-center">
                <div className={`w-14 h-14 rounded-2xl flex items-center justify-center ${
                  phase === "locked" ? "bg-red-500/10 border border-red-500/28 red-glow" : "bg-cyan-400/10 border border-cyan-400/28 cyber-glow"
                }`}>
                  <Lock size={24} className={phase === "locked" ? "text-red-400" : "text-cyan-400"} />
                </div>
              </div>
            </div>

            {/* Access panel */}
            <div className="card p-6" style={{ borderColor: "rgba(255,23,68,.14)" }}>
              <div className="text-center mb-7">
                <p className="text-xs text-gray-500 font-orbitron tracking-wider mb-3">EXAM STARTS IN</p>
                <div className="flex items-center justify-center gap-4">
                  {[{ v: h, l: "HRS" }, { v: m, l: "MIN" }, { v: s, l: "SEC" }].map(t => (
                    <div key={t.l} className="text-center">
                      <div className="font-orbitron text-3xl font-bold text-red-400 red-glow leading-none">
                        {String(t.v).padStart(2, "0")}
                      </div>
                      <div className="text-xs text-gray-600 mt-1">{t.l}</div>
                    </div>
                  ))}
                </div>
              </div>

              {(phase === "locked" || phase === "entering") && (
                <div>
                  <p className="text-xs text-gray-500 font-orbitron tracking-wider mb-3 text-center">ENTER ACCESS CODE</p>
                  <div className="flex gap-2 justify-center mb-5">
                    {code.map((c, i) => (
                      <input
                        key={i} ref={el => { refs.current[i] = el; }}
                        type="text" maxLength={1} value={c}
                        onChange={e => handleCodeInput(i, e.target.value)}
                        className="w-9 h-11 text-center font-orbitron text-sm font-bold rounded-lg focus:outline-none transition-all"
                        style={{
                          background: "rgba(255,255,255,.05)",
                          border: `1px solid ${phase === "entering" ? "rgba(255,23,68,.35)" : "rgba(0,229,255,.2)"}`,
                          color: phase === "entering" ? "#ff1744" : "#00e5ff",
                        }}
                      />
                    ))}
                  </div>
                  {phase === "locked" ? (
                    <button onClick={() => setPhase("entering")}
                      className="w-full py-3 rounded-xl text-sm font-medium bg-red-500/12 border border-red-500/25 text-red-400 hover:bg-red-500/20 transition-all"
                    >Request Access</button>
                  ) : (
                    <button onClick={handleVerify}
                      className="w-full py-3 rounded-xl text-sm font-medium bg-cyan-400/15 border border-cyan-400/25 text-cyan-400 hover:bg-cyan-400/22 transition-all flex items-center justify-center gap-2"
                    ><Fingerprint size={14} />Verify Identity</button>
                  )}
                </div>
              )}

              {phase === "verifying" && (
                <div className="text-center py-4">
                  <div className="w-14 h-14 rounded-full border-2 border-cyan-400/30 border-t-cyan-400 animate-spin mx-auto mb-4" />
                  <p className="text-sm text-cyan-400 font-orbitron tracking-wider">VERIFYING...</p>
                  <p className="text-xs text-gray-500 mt-2">Connecting to Stellar blockchain</p>
                </div>
              )}
            </div>

            {/* Terminal */}
            <div className="card p-5" style={{ borderColor: "rgba(0,229,255,.1)" }}>
              <div className="flex items-center gap-2 mb-4">
                <Terminal size={13} className="text-cyan-400" />
                <span className="text-xs text-cyan-400 font-orbitron tracking-wider">SYSTEM LOG</span>
                <span className="ml-auto w-2 h-2 rounded-full bg-green-400 neon-pulse" />
              </div>
              <div className="space-y-1.5 font-mono-jb text-xs mb-4">
                {termLines.map((line, i) => (
                  <p key={i} className={
                    line.startsWith(">>") ? "text-cyan-400" :
                    line.includes("CONFIRMED") || line.includes("ACTIVE") || line.includes("SECURED") ? "text-green-400" :
                    "text-gray-500"
                  }>{line}</p>
                ))}
                <p className="text-gray-600"><span className="text-cyan-500">$</span> <span className="blink">_</span></p>
              </div>
              <div className="border-t border-white/5 pt-4 space-y-2.5">
                {[
                  { label: "Paper Integrity", status: "VERIFIED" },
                  { label: "Tamper Detection", status: "ACTIVE" },
                  { label: "Encryption", status: "AES-256" },
                  { label: "Blockchain Sync", status: "LIVE" },
                ].map(item => (
                  <div key={item.label} className="flex justify-between items-center">
                    <span className="text-xs text-gray-500">{item.label}</span>
                    <span className="text-xs font-orbitron text-green-400">{item.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {phase === "active" && (
          <div className="w-full max-w-4xl">
            {/* Cinematic header */}
            <div className="text-center mb-8">
              <div className="inline-flex items-center gap-3 mb-5">
                <div className="flex-1 w-16 h-px bg-gradient-to-r from-transparent to-cyan-500/40" />
                <div className="w-14 h-14 rounded-2xl bg-green-500/15 border border-green-500/30 flex items-center justify-center cyber-glow">
                  <CheckCircle size={26} className="text-green-400" />
                </div>
                <div className="flex-1 w-16 h-px bg-gradient-to-l from-transparent to-cyan-500/40" />
              </div>
              <p className="font-orbitron text-2xl font-bold text-white tracking-widest mb-1">EXAMINATION MODE</p>
              <p className="font-orbitron text-sm text-green-400 tracking-[0.3em] mb-3">ACTIVATED</p>
              <p className="text-sm text-gray-500 font-mono-jb">Identity verified · Paper unlocked · AI proctoring active · Blockchain sealed</p>
            </div>

            {/* Timer display */}
            <div className="text-center mb-7">
              <div className="inline-flex items-center gap-6 px-10 py-5 rounded-3xl dark:bg-cyan-400/5 dark:border dark:border-cyan-400/18 bg-white border border-blue-100 shadow-lg">
                {[
                  { v: "03", l: "HRS" },
                  { v: "00", l: "MIN" },
                  { v: "00", l: "SEC" },
                ].map((t, i) => (
                  <div key={t.l} className="text-center">
                    {i > 0 && <span className="sr-only">:</span>}
                    <div className="font-orbitron text-5xl font-black dark:text-cyan-400 text-blue-700 leading-none cyber-glow">{t.v}</div>
                    <div className="text-xs dark:text-gray-600 text-gray-400 mt-1 tracking-widest">{t.l}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Exam details grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
              {[
                { label: "Questions",  val: "50" },
                { label: "Marks",      val: "100" },
                { label: "Duration",   val: "3 Hrs" },
                { label: "Sections",   val: "4" },
              ].map(s => (
                <div key={s.label} className="dark:bg-white/3 dark:border dark:border-white/6 bg-white border border-gray-100 rounded-2xl p-4 text-center shadow-sm">
                  <p className="font-orbitron text-3xl font-bold dark:text-white text-gray-900 mb-1">{s.val}</p>
                  <p className="text-xs dark:text-gray-500 text-gray-400">{s.label}</p>
                </div>
              ))}
            </div>

            {/* Status indicators */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-6">
              {[
                { l: "AI Proctor",      s: "ACTIVE",    c: "green" },
                { l: "Blockchain Lock", s: "SEALED",    c: "cyan"  },
                { l: "Tamper Guard",    s: "ENABLED",   c: "green" },
                { l: "Screen Record",   s: "RECORDING", c: "red"   },
              ].map(x => (
                <div key={x.l} className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs ${
                  x.c === "green" ? "dark:bg-green-500/8 dark:border dark:border-green-500/20 bg-green-50 border border-green-200"
                  : x.c === "red" ? "dark:bg-red-500/8 dark:border dark:border-red-500/20 bg-red-50 border border-red-200"
                                  : "dark:bg-cyan-400/8 dark:border dark:border-cyan-400/18 bg-blue-50 border border-blue-200"
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 neon-pulse ${x.c === "green" ? "bg-green-400" : x.c === "red" ? "bg-red-400" : "dark:bg-cyan-400 bg-blue-500"}`} />
                  <div>
                    <p className={`font-orbitron font-bold text-[9px] tracking-wider ${x.c === "green" ? "dark:text-green-400 text-green-700" : x.c === "red" ? "dark:text-red-400 text-red-600" : "dark:text-cyan-400 text-blue-600"}`}>{x.s}</p>
                    <p className="dark:text-gray-500 text-gray-400 text-[9px]">{x.l}</p>
                  </div>
                </div>
              ))}
            </div>

            <button onClick={startExam} className="w-full py-5 rounded-2xl font-orbitron font-bold text-sm tracking-widest cyber-glow dark:bg-gradient-to-r dark:from-cyan-500/18 dark:to-blue-500/18 dark:border dark:border-cyan-400/28 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 dark:hover:from-cyan-500/26 transition-all active:scale-95 flex items-center justify-center gap-3">
              <Sparkles size={18} />BEGIN EXAMINATION · AI-Generated Paper
            </button>
          </div>
        )}

        {/* Generating phase */}
        {phase === "generating" && (
          <div className="text-center py-16">
            <div className="relative w-20 h-20 mx-auto mb-6">
              <div className="absolute inset-0 rounded-full border-2 border-cyan-400/20 animate-ping" />
              <div className="absolute inset-2 rounded-full border-2 border-cyan-400/50 border-t-transparent animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <FileText size={22} className="text-cyan-400" />
              </div>
            </div>
            <p className="font-orbitron text-xl font-bold text-white mb-2">Generating Examination Paper</p>
            <p className="text-sm text-gray-400">AI is composing your unique exam questions…</p>
            {examGenError && <p className="text-xs text-red-400 mt-3">{examGenError}</p>}
          </div>
        )}

        {/* Exam phase */}
        {phase === "exam" && examQs.length > 0 && (
          <div className="w-full max-w-3xl">
            {/* Exam header */}
            <div className="flex items-center justify-between mb-5 px-1">
              <div>
                <p className="font-orbitron text-xs text-cyan-400 tracking-widest mb-0.5">QUESTION {examCurrent + 1} / {examQs.length}</p>
                <p className="text-xs text-gray-500">{examQs[examCurrent].topic} · {examQs[examCurrent].diff}</p>
              </div>
              <div className="font-orbitron text-xl font-bold text-red-400 red-glow">
                {String(Math.floor(examTimer / 3600)).padStart(2,"0")}:{String(Math.floor((examTimer % 3600) / 60)).padStart(2,"0")}:{String(examTimer % 60).padStart(2,"0")}
              </div>
            </div>
            {/* Progress */}
            <div className="h-1 rounded-full bg-white/6 mb-6 overflow-hidden">
              <div className="h-full rounded-full bg-cyan-400 transition-all duration-300" style={{ width: `${((examCurrent + 1) / examQs.length) * 100}%` }} />
            </div>
            {/* Question card */}
            <div className="card p-7 mb-5" style={{ borderColor: "rgba(0,229,255,.14)" }}>
              <p className="text-base text-white font-medium leading-relaxed mb-6">{examQs[examCurrent].q}</p>
              <div className="space-y-3">
                {examQs[examCurrent].opts.map((opt, i) => (
                  <button key={i} onClick={() => {
                    const na = [...examAnswers]; na[examCurrent] = i; setExamAnswers(na);
                  }}
                    className={`w-full text-left px-5 py-3.5 rounded-xl border text-sm font-medium transition-all active:scale-98 ${
                      examAnswers[examCurrent] === i
                        ? "dark:bg-cyan-400/18 dark:border-cyan-400/45 dark:text-cyan-300 border-blue-400 bg-blue-50 text-blue-700"
                        : "dark:bg-white/3 dark:border-white/8 dark:text-gray-300 dark:hover:bg-white/6 border-gray-200 text-gray-700 hover:bg-gray-50"
                    }`}>
                    <span className="font-orbitron text-xs mr-3 opacity-60">{String.fromCharCode(65 + i)}.</span>{opt}
                  </button>
                ))}
              </div>
            </div>
            {/* Navigation */}
            <div className="flex items-center gap-3">
              <button onClick={() => setExamCurrent(c => Math.max(0, c - 1))} disabled={examCurrent === 0}
                className="px-5 py-3 rounded-xl text-sm text-gray-400 border border-white/10 hover:text-white hover:border-white/20 transition-all active:scale-95 disabled:opacity-30">
                <ChevronLeft size={16} />
              </button>
              {/* Question dots */}
              <div className="flex-1 flex flex-wrap gap-1.5 justify-center">
                {examQs.map((_, i) => (
                  <button key={i} onClick={() => setExamCurrent(i)}
                    className={`w-7 h-7 rounded-lg text-xs font-orbitron font-bold transition-all ${
                      i === examCurrent ? "dark:bg-cyan-400/30 dark:border dark:border-cyan-400/60 dark:text-cyan-300"
                      : examAnswers[i] !== null ? "dark:bg-green-500/20 dark:text-green-400"
                      : "dark:bg-white/5 dark:text-gray-500 text-gray-400"
                    }`}>{i + 1}</button>
                ))}
              </div>
              {examCurrent < examQs.length - 1 ? (
                <button onClick={() => setExamCurrent(c => c + 1)}
                  className="px-5 py-3 rounded-xl text-sm dark:text-cyan-400 text-blue-600 border dark:border-cyan-400/28 border-blue-200 hover:dark:bg-cyan-400/10 transition-all active:scale-95">
                  <ChevronRight size={16} />
                </button>
              ) : (
                <button onClick={submitExam}
                  className="px-6 py-3 rounded-xl text-sm font-orbitron font-bold dark:text-cyan-400 dark:border dark:border-cyan-400/35 dark:bg-cyan-400/10 dark:hover:bg-cyan-400/18 border border-blue-300 text-blue-600 bg-blue-50 hover:bg-blue-100 transition-all active:scale-95">
                  SUBMIT
                </button>
              )}
            </div>
          </div>
        )}

        {/* Submitted phase */}
        {phase === "submitted" && (
          <div className="w-full max-w-2xl text-center">
            <div className="w-20 h-20 rounded-full bg-green-500/15 border border-green-500/30 flex items-center justify-center mx-auto mb-6 cyber-glow">
              <CheckCircle size={36} className="text-green-400" />
            </div>
            <p className="font-orbitron text-2xl font-bold text-white mb-2">EXAMINATION SUBMITTED</p>
            <p className="text-sm text-gray-400 mb-2">Blockchain-sealed · Submission recorded</p>
            {(() => {
              const score = examAnswers.filter((a, i) => a === examQs[i]?.correct).length;
              const pct = Math.round((score / examQs.length) * 100);
              return (
                <div className="mt-6">
                  <div className={`font-orbitron text-7xl font-black mb-2 ${pct >= 80 ? "text-cyan-400" : pct >= 60 ? "text-yellow-400" : "text-red-400"}`}>{pct}%</div>
                  <p className="text-gray-400 text-sm mb-6">{score}/{examQs.length} correct</p>
                  <div className="space-y-2 text-left mb-6">
                    {examQs.map((eq, i) => (
                      <div key={i} className={`flex items-start gap-3 p-3 rounded-xl text-xs ${
                        examAnswers[i] === eq.correct
                          ? "dark:bg-green-500/8 dark:border dark:border-green-500/20 bg-green-50 border border-green-200"
                          : "dark:bg-red-500/8 dark:border dark:border-red-500/20 bg-red-50 border border-red-200"
                      }`}>
                        <span className={`font-orbitron font-bold flex-shrink-0 ${examAnswers[i] === eq.correct ? "dark:text-green-400 text-green-600" : "dark:text-red-400 text-red-600"}`}>
                          {examAnswers[i] === eq.correct ? "✓" : "✗"}
                        </span>
                        <div>
                          <p className="dark:text-gray-200 text-gray-700 mb-0.5">{eq.q}</p>
                          {examAnswers[i] !== eq.correct && (
                            <p className="dark:text-green-400 text-green-700">Correct: {eq.opts[eq.correct]}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  <button onClick={() => setPhase("active")}
                    className="px-8 py-3 rounded-xl font-orbitron text-sm font-bold dark:text-cyan-400 dark:border dark:border-cyan-400/35 dark:bg-cyan-400/10 dark:hover:bg-cyan-400/18 border border-blue-300 text-blue-600 bg-blue-50 transition-all active:scale-95">
                    TRY AGAIN
                  </button>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}

function CertificatePage() {
  const [verified, setVerified] = useState(false);
  const [verifying, setVerifying] = useState(false);

  function handleVerify() {
    setVerifying(true);
    setTimeout(() => { setVerifying(false); setVerified(true); }, 2000);
  }

  return (
    <div className="pt-16 min-h-screen px-5 py-10 dark:bg-[#050508] bg-[#f8faff]">
      <div className="max-w-5xl mx-auto">
        <div className="text-center mb-10">
          <h2 className="font-playfair text-3xl dark:text-white text-gray-900 mb-2">Blockchain Certificate Verification</h2>
          <p className="dark:text-gray-500 text-gray-500 text-sm">Powered by Stellar Network · Tamper-proof · Instantly Verifiable</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Certificate */}
          <div className="lg:col-span-3">
            <div className="bg-white rounded-2xl p-8 shadow-2xl relative overflow-hidden">
              <div className="absolute top-5 left-5 w-10 h-10 border-l-2 border-t-2 border-yellow-400" />
              <div className="absolute top-5 right-5 w-10 h-10 border-r-2 border-t-2 border-yellow-400" />
              <div className="absolute bottom-5 left-5 w-10 h-10 border-l-2 border-b-2 border-yellow-400" />
              <div className="absolute bottom-5 right-5 w-10 h-10 border-r-2 border-b-2 border-yellow-400" />
              <div className="absolute inset-0 opacity-[0.04]" style={{ backgroundImage: "radial-gradient(circle, #1a1a3e 1px, transparent 1px)", backgroundSize: "18px 18px" }} />

              <div className="relative text-center py-4">
                <div className="flex items-center justify-center gap-2 mb-5">
                  <Brain size={18} className="text-blue-700" />
                  <span className="font-orbitron font-bold text-blue-800 tracking-widest text-xs">NEUROLEARN</span>
                </div>
                <p className="text-xs text-gray-400 uppercase tracking-[0.3em] mb-3 font-medium">Certificate of Achievement</p>
                <div className="w-28 h-px bg-gradient-to-r from-transparent via-yellow-400 to-transparent mx-auto mb-5" />
                <p className="text-sm text-gray-500 mb-1.5">This is to certify that</p>
                <h2 className="font-playfair text-3xl font-bold text-gray-900 mb-1.5">Arjun Sharma</h2>
                <p className="text-sm text-gray-500 mb-5">has successfully completed</p>
                <div className="inline-block px-8 py-3 rounded-xl bg-blue-50 border border-blue-200 mb-6">
                  <p className="font-playfair text-xl font-semibold text-blue-900">Advanced Computer Science</p>
                  <p className="text-xs text-blue-500 mt-0.5">with Distinction</p>
                </div>
                <div className="flex justify-center gap-8 mb-6">
                  {[
                    { val: "94.8%", label: "Final Score" },
                    { val: "A+", label: "Grade" },
                    { val: "#3", label: "Class Rank" },
                  ].map((s, i) => (
                    <div key={s.label} className="text-center flex items-center gap-8">
                      <div>
                        <p className="text-2xl font-bold text-gray-900 font-orbitron">{s.val}</p>
                        <p className="text-xs text-gray-400">{s.label}</p>
                      </div>
                      {i < 2 && <div className="w-px h-10 bg-gray-200" />}
                    </div>
                  ))}
                </div>
                <div className="w-28 h-px bg-gradient-to-r from-transparent via-yellow-400 to-transparent mx-auto mb-6" />
                <div className="flex justify-between items-end mt-2">
                  <div className="text-left">
                    <div className="w-24 h-px bg-gray-300 mb-1" />
                    <p className="text-xs text-gray-400">Dr. Rajesh Kumar</p>
                    <p className="text-xs text-gray-300">Director, NeuroLearn</p>
                  </div>
                  <div className="text-center">
                    <div className="w-14 h-14 rounded-full border-2 border-yellow-400 flex items-center justify-center mx-auto">
                      <Award size={26} className="text-yellow-500" />
                    </div>
                    <p className="text-xs text-gray-400 mt-1">Official Seal</p>
                  </div>
                  <div className="text-right">
                    <div className="w-24 h-px bg-gray-300 mb-1 ml-auto" />
                    <p className="text-xs text-gray-400">May 21, 2026</p>
                    <p className="text-xs text-gray-300">Date Issued</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Verification panel */}
          <div className="lg:col-span-2 space-y-4">
            <div className="card p-5">
              <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider mb-3">CERTIFICATE ID</p>
              <p className="font-mono-jb text-sm dark:text-cyan-400 text-blue-600 break-all leading-relaxed">
                NL-2026-CS-ADV-7a3f9b2c-8e1d4f6a
              </p>
              <div className="my-4 h-px dark:bg-white/5 bg-gray-100" />
              <p className="text-xs dark:text-gray-500 text-gray-400 mb-1.5">Blockchain Transaction Hash</p>
              <p className="font-mono-jb text-xs dark:text-gray-400 text-gray-500 break-all leading-relaxed">
                0x7a3f9b2c8e1d4f6a92b3c4d5e6f7a8b9c0d1e2f3
              </p>
            </div>

            <div className={`card p-5 ${verified ? "dark:border-green-500/25" : ""}`}>
              <div className="flex items-center gap-3 mb-4">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center border ${
                  verified ? "dark:bg-green-500/14 bg-green-50 dark:border-green-500/25 border-green-200" : "dark:bg-cyan-400/12 bg-blue-50 dark:border-cyan-400/25 border-blue-200"
                }`}>
                  {verified ? <CheckCircle size={19} className="dark:text-green-400 text-green-600" /> : <Database size={19} className="dark:text-cyan-400 text-blue-600" />}
                </div>
                <div>
                  <p className="text-sm font-medium dark:text-white text-gray-900">
                    {verified ? "Verified on Blockchain" : "Stellar Blockchain"}
                  </p>
                  <p className="text-xs dark:text-gray-500 text-gray-400 mt-0.5">
                    {verified ? "Tamper-proof confirmed" : "Ready to verify"}
                  </p>
                </div>
              </div>
              <div className="space-y-2 mb-4">
                {[
                  { label: "Blockchain", val: "Stellar Mainnet", ok: true },
                  { label: "Block Height", val: "#18,492,801", ok: true },
                  { label: "Tamper Status", val: verified ? "CLEAN" : "PENDING", ok: verified },
                  { label: "Issuer Verified", val: verified ? "YES" : "—", ok: verified },
                ].map(item => (
                  <div key={item.label} className="flex justify-between">
                    <span className="text-xs dark:text-gray-500 text-gray-400">{item.label}</span>
                    <span className={`text-xs font-mono-jb font-medium ${item.ok ? "dark:text-green-400 text-green-600" : "dark:text-gray-500 text-gray-400"}`}>{item.val}</span>
                  </div>
                ))}
              </div>
              <button
                onClick={handleVerify}
                disabled={verifying || verified}
                className={`w-full py-3 rounded-xl text-sm font-medium transition-all flex items-center justify-center gap-2 ${
                  verified
                    ? "dark:bg-green-500/12 dark:border dark:border-green-500/25 dark:text-green-400 bg-green-50 border border-green-200 text-green-600"
                    : "dark:bg-cyan-400/14 dark:border dark:border-cyan-400/25 dark:text-cyan-400 dark:hover:bg-cyan-400/22 bg-blue-50 border border-blue-200 text-blue-600 hover:bg-blue-100"
                }`}
              >
                {verifying ? (
                  <><div className="w-4 h-4 border-2 dark:border-cyan-400/35 border-blue-400/35 dark:border-t-cyan-400 border-t-blue-500 rounded-full animate-spin" />Verifying on chain...</>
                ) : verified ? (
                  <><CheckCircle size={14} />Certificate Verified</>
                ) : (
                  <><Eye size={14} />Verify on Stellar</>
                )}
              </button>
            </div>

            {verified && (
              <div className="card p-5" style={{ borderColor: "rgba(16,185,129,.2)" }}>
                <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider mb-3">TAMPER DETECTION REPORT</p>
                <div className="space-y-2">
                  {[
                    "Digital signature: VALID",
                    "Content hash: MATCHED",
                    "Timestamp integrity: OK",
                    "Issuer chain: AUTHENTIC",
                    "Revocation status: ACTIVE",
                  ].map(line => (
                    <div key={line} className="flex items-center gap-2 text-xs">
                      <CheckCircle size={11} className="text-green-400 flex-shrink-0" />
                      <span className="dark:text-gray-400 text-gray-600 font-mono-jb">{line}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function AdminDashboard({ setPage }: { setPage: (p: Page) => void }) {
  const DEFAULT_PASS = "neuro2026";

  const [adminAuthed,  setAdminAuthed]  = useState(false);
  const [authMode,     setAuthMode]     = useState<"login" | "create">("login");
  const [storedPass,   setStoredPass]   = useState(DEFAULT_PASS);
  const [hasCustom,    setHasCustom]    = useState(false);
  const [authPass,     setAuthPass]     = useState("");
  const [newPass,      setNewPass]      = useState("");
  const [confirmPass,  setConfirmPass]  = useState("");
  const [showPass,     setShowPass]     = useState(false);
  const [authError,    setAuthError]    = useState("");
  const [authLoading,  setAuthLoading]  = useState(false);
  const [createSuccess,setCreateSuccess]= useState(false);
  const [generating,   setGenerating]   = useState(false);
  const [generated,    setGenerated]    = useState(false);
  const [subject,      setSubject]      = useState("Computer Science");
  const [difficulty,   setDifficulty]   = useState("Mixed");
  const [qCount,       setQCount]       = useState("50");

  function handleAuth() {
    setAuthLoading(true); setAuthError("");
    setTimeout(() => {
      setAuthLoading(false);
      if (authPass === storedPass) { setAdminAuthed(true); setAuthPass(""); }
      else { setAuthError("Invalid passphrase. Please try again."); setAuthPass(""); }
    }, 1000);
  }

  function handleCreate() {
    if (newPass.length < 6) { setAuthError("Passphrase must be at least 6 characters."); return; }
    if (newPass !== confirmPass) { setAuthError("Passphrases do not match."); return; }
    setAuthLoading(true); setAuthError("");
    setTimeout(() => {
      setAuthLoading(false);
      setStoredPass(newPass);
      setHasCustom(true);
      setNewPass(""); setConfirmPass("");
      setCreateSuccess(true);
      setTimeout(() => { setCreateSuccess(false); setAuthMode("login"); }, 2000);
    }, 1000);
  }

  function switchMode(m: "login" | "create") {
    setAuthMode(m); setAuthError(""); setAuthPass(""); setNewPass(""); setConfirmPass(""); setShowPass(false);
  }

  function handleGenerate() {
    setGenerating(true);
    setTimeout(() => { setGenerating(false); setGenerated(true); }, 2400);
  }

  if (!adminAuthed) {
    return (
      <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff] flex items-center justify-center px-4 dark:bg-grid bg-grid-light">
        <div className="w-full max-w-sm">
          {/* Header */}
          <div className="text-center mb-8">
            <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-4 ${authMode === "create" ? "dark:bg-cyan-400/15 dark:border dark:border-cyan-400/28 bg-blue-100 border border-blue-200 cyber-glow" : "dark:bg-red-500/15 dark:border dark:border-red-500/28 bg-red-100 border border-red-200 red-glow"}`}>
              {authMode === "create" ? <Key size={26} className="dark:text-cyan-400 text-blue-600" /> : <Lock size={26} className="dark:text-red-400 text-red-600" />}
            </div>
            <h1 className="font-orbitron text-xl dark:text-white text-gray-900 tracking-wide mb-1">
              {authMode === "create" ? "CREATE PASSPHRASE" : "ADMIN ACCESS"}
            </h1>
            <p className="text-xs dark:text-gray-500 text-gray-400">
              {authMode === "create" ? "Set a new secure passphrase for this portal" : "NeuroLearn Secure Portal · Role: Teacher/Admin"}
            </p>
          </div>

          {/* Mode toggle */}
          <div className="flex rounded-2xl overflow-hidden dark:border dark:border-white/8 border border-gray-200 mb-5">
            {(["login", "create"] as const).map(m => (
              <button key={m} onClick={() => switchMode(m)}
                className={`flex-1 py-2.5 text-xs font-semibold font-orbitron tracking-wider transition-all ${
                  authMode === m
                    ? m === "login"
                      ? "dark:bg-red-500/18 dark:text-red-400 bg-red-600 text-white"
                      : "dark:bg-cyan-400/18 dark:text-cyan-400 bg-blue-600 text-white"
                    : "dark:text-gray-500 dark:hover:text-gray-200 text-gray-400 hover:text-gray-700"
                }`}>
                {m === "login" ? "SIGN IN" : "CREATE PASSWORD"}
              </button>
            ))}
          </div>

          <div className="card p-6 space-y-4">
            {/* Admin ID — always visible */}
            <div>
              <label className="text-xs dark:text-gray-400 text-gray-500 mb-2 block font-orbitron tracking-wider">ADMIN ID</label>
              <div className="flex items-center gap-2 dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2.5">
                <Fingerprint size={13} className="dark:text-cyan-400 text-blue-600 flex-shrink-0" />
                <span className="text-sm dark:text-gray-300 text-gray-600 font-mono-jb">admin@neurolearn.ai</span>
              </div>
            </div>

            {/* LOGIN mode */}
            {authMode === "login" && (
              <>
                <div>
                  <label className="text-xs dark:text-gray-400 text-gray-500 mb-2 block font-orbitron tracking-wider">PASSPHRASE</label>
                  <div className={`flex items-center gap-2 dark:bg-white/5 bg-gray-50 rounded-xl px-3 py-2.5 border transition-all ${authError ? "dark:border-red-500/40 border-red-400" : "dark:border-white/10 border-gray-200 focus-within:dark:border-red-500/35 focus-within:border-red-400"}`}>
                    <Key size={13} className={`flex-shrink-0 ${authError ? "dark:text-red-400 text-red-500" : "dark:text-gray-500 text-gray-400"}`} />
                    <input
                      type={showPass ? "text" : "password"}
                      value={authPass}
                      onChange={e => { setAuthPass(e.target.value); setAuthError(""); }}
                      onKeyDown={e => { if (e.key === "Enter") handleAuth(); }}
                      placeholder="Enter passphrase…"
                      className="flex-1 bg-transparent text-sm dark:text-white text-gray-900 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none"
                    />
                    <button onClick={() => setShowPass(s => !s)} className="dark:text-gray-600 text-gray-400 hover:dark:text-gray-300 hover:text-gray-600 transition-colors">
                      <Eye size={12} />
                    </button>
                  </div>
                  {authError && <p className="text-xs dark:text-red-400 text-red-500 mt-1.5 flex items-center gap-1"><AlertCircle size={10} />{authError}</p>}
                  {!hasCustom && !authError && <p className="text-xs dark:text-gray-600 text-gray-400 mt-1.5">Default: <span className="font-mono-jb">neuro2026</span></p>}
                </div>
                <button onClick={handleAuth} disabled={!authPass || authLoading}
                  className="w-full py-3 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 red-glow dark:bg-gradient-to-r dark:from-red-500/18 dark:to-red-600/18 dark:border dark:border-red-500/28 dark:text-red-400 bg-red-600 text-white hover:bg-red-700 dark:hover:from-red-500/26 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {authLoading ? <><div className="w-4 h-4 border-2 dark:border-red-400/35 border-white/40 dark:border-t-red-400 border-t-white rounded-full animate-spin" />Verifying…</> : <><LogIn size={14} />Authenticate</>}
                </button>
              </>
            )}

            {/* CREATE PASSWORD mode */}
            {authMode === "create" && (
              <>
                {createSuccess ? (
                  <div className="py-6 text-center">
                    <div className="w-12 h-12 rounded-2xl dark:bg-green-500/15 bg-green-100 border dark:border-green-500/25 border-green-200 flex items-center justify-center mx-auto mb-3">
                      <CheckCircle size={22} className="dark:text-green-400 text-green-600" />
                    </div>
                    <p className="text-sm font-semibold dark:text-green-400 text-green-600">Passphrase created!</p>
                    <p className="text-xs dark:text-gray-500 text-gray-400 mt-1">Redirecting to sign in…</p>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="text-xs dark:text-gray-400 text-gray-500 mb-2 block font-orbitron tracking-wider">NEW PASSPHRASE</label>
                      <div className={`flex items-center gap-2 dark:bg-white/5 bg-gray-50 rounded-xl px-3 py-2.5 border transition-all ${authError && newPass ? "dark:border-red-500/40 border-red-400" : "dark:border-white/10 border-gray-200 focus-within:dark:border-cyan-400/35 focus-within:border-blue-400"}`}>
                        <Key size={13} className="dark:text-gray-500 text-gray-400 flex-shrink-0" />
                        <input
                          type={showPass ? "text" : "password"}
                          value={newPass}
                          onChange={e => { setNewPass(e.target.value); setAuthError(""); }}
                          placeholder="Min. 6 characters…"
                          className="flex-1 bg-transparent text-sm dark:text-white text-gray-900 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none"
                        />
                        <button onClick={() => setShowPass(s => !s)} className="dark:text-gray-600 text-gray-400 hover:dark:text-gray-300 hover:text-gray-600 transition-colors">
                          <Eye size={12} />
                        </button>
                      </div>
                      {/* Strength indicator */}
                      {newPass.length > 0 && (
                        <div className="mt-2 flex gap-1">
                          {[
                            { min: 1, color: "#f87171" },
                            { min: 4, color: "#fb923c" },
                            { min: 6, color: "#facc15" },
                            { min: 8, color: "#4ade80" },
                          ].map((seg, i) => (
                            <div key={i} className="flex-1 h-1 rounded-full transition-all" style={{ background: newPass.length >= seg.min ? seg.color : "rgba(128,128,128,0.15)" }} />
                          ))}
                          <span className="text-[10px] dark:text-gray-500 text-gray-400 ml-1 flex-shrink-0">
                            {newPass.length < 4 ? "Weak" : newPass.length < 6 ? "Fair" : newPass.length < 8 ? "Good" : "Strong"}
                          </span>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="text-xs dark:text-gray-400 text-gray-500 mb-2 block font-orbitron tracking-wider">CONFIRM PASSPHRASE</label>
                      <div className={`flex items-center gap-2 dark:bg-white/5 bg-gray-50 rounded-xl px-3 py-2.5 border transition-all ${confirmPass && confirmPass !== newPass ? "dark:border-red-500/40 border-red-400" : confirmPass && confirmPass === newPass ? "dark:border-green-500/40 border-green-400" : "dark:border-white/10 border-gray-200 focus-within:dark:border-cyan-400/35 focus-within:border-blue-400"}`}>
                        <Key size={13} className={`flex-shrink-0 ${confirmPass && confirmPass !== newPass ? "dark:text-red-400 text-red-500" : confirmPass === newPass && confirmPass ? "dark:text-green-400 text-green-500" : "dark:text-gray-500 text-gray-400"}`} />
                        <input
                          type={showPass ? "text" : "password"}
                          value={confirmPass}
                          onChange={e => { setConfirmPass(e.target.value); setAuthError(""); }}
                          onKeyDown={e => { if (e.key === "Enter") handleCreate(); }}
                          placeholder="Re-enter passphrase…"
                          className="flex-1 bg-transparent text-sm dark:text-white text-gray-900 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none"
                        />
                        {confirmPass && confirmPass === newPass && <CheckCircle size={12} className="dark:text-green-400 text-green-500 flex-shrink-0" />}
                      </div>
                    </div>
                    {authError && <p className="text-xs dark:text-red-400 text-red-500 flex items-center gap-1"><AlertCircle size={10} />{authError}</p>}
                    <button onClick={handleCreate} disabled={!newPass || !confirmPass || authLoading}
                      className="w-full py-3 rounded-xl text-sm font-semibold transition-all flex items-center justify-center gap-2 cyber-glow dark:bg-gradient-to-r dark:from-cyan-500/18 dark:to-blue-600/18 dark:border dark:border-cyan-400/28 dark:text-cyan-400 bg-blue-600 text-white hover:bg-blue-700 dark:hover:from-cyan-500/26 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {authLoading ? <><div className="w-4 h-4 border-2 dark:border-cyan-400/35 border-white/40 dark:border-t-cyan-400 border-t-white rounded-full animate-spin" />Creating…</> : <><Key size={14} />Set Passphrase</>}
                    </button>
                  </>
                )}
              </>
            )}
          </div>

          <div className="mt-4 text-center">
            <p className="text-xs dark:text-gray-600 text-gray-400">Secured with AES-256 · Blockchain-verified session</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-16 min-h-screen px-5 py-7 dark:bg-[#050508] bg-[#f8faff]">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-7 flex-wrap gap-4">
          <div>
            <h2 className="font-playfair text-2xl dark:text-white text-gray-900">Teacher Dashboard</h2>
            <p className="text-sm dark:text-gray-500 text-gray-400 mt-0.5">AI-powered examination management · NeuroLearn Admin v2.4</p>
          </div>
          <div className="flex items-center gap-3">
            <div className="card px-3.5 py-2 flex items-center gap-2">
              <Wifi size={12} className="text-green-400 neon-pulse" />
              <span className="text-xs dark:text-green-400 text-green-600">Blockchain: Live</span>
            </div>
            <div className="card px-3.5 py-2 flex items-center gap-2">
              <Users size={12} className="dark:text-cyan-400 text-blue-600" />
              <span className="text-xs dark:text-cyan-400 text-blue-600">247 Online</span>
            </div>
            <button onClick={() => setAdminAuthed(false)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs dark:bg-red-500/10 dark:border dark:border-red-500/18 dark:text-red-400 bg-red-50 border border-red-200 text-red-600 hover:dark:bg-red-500/18 hover:bg-red-100 transition-all">
              <LogOut size={11} />Logout
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* AI Question Generator */}
          <div className="card p-5">
            <div className="flex items-center gap-2 mb-5">
              <Sparkles size={15} className="dark:text-cyan-400 text-blue-600" />
              <h3 className="font-medium dark:text-white text-gray-900">AI Question Generator</h3>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-xs dark:text-gray-500 text-gray-400 mb-1.5 block">Subject</label>
                <select value={subject} onChange={e => setSubject(e.target.value)}
                  className="w-full dark:bg-white/5 bg-gray-50 dark:border dark:border-cyan-400/14 border border-gray-200 rounded-xl px-3 py-2.5 text-sm dark:text-white text-gray-900 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all"
                >
                  {["Computer Science", "Mathematics", "Physics", "Chemistry"].map(s => (
                    <option key={s} value={s} className="dark:bg-[#0d0d1a]">{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs dark:text-gray-500 text-gray-400 mb-1.5 block">Topics</label>
                <input type="text" placeholder="Data Structures, Algorithms, OOP..."
                  className="w-full dark:bg-white/5 bg-gray-50 dark:border dark:border-cyan-400/14 border border-gray-200 rounded-xl px-3 py-2.5 text-sm dark:text-white text-gray-900 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all"
                />
              </div>
              <div>
                <label className="text-xs dark:text-gray-500 text-gray-400 mb-1.5 block">Difficulty</label>
                <div className="flex rounded-xl overflow-hidden dark:border dark:border-cyan-400/14 border border-gray-200">
                  {["Easy", "Mixed", "Hard"].map(d => (
                    <button key={d} onClick={() => setDifficulty(d)}
                      className={`flex-1 py-2 text-xs font-medium transition-all ${
                        difficulty === d
                          ? d === "Hard" ? "dark:bg-red-500/25 dark:text-red-400 bg-red-500 text-white"
                            : d === "Easy" ? "dark:bg-green-500/22 dark:text-green-400 bg-green-500 text-white"
                            : "dark:bg-cyan-400/22 dark:text-cyan-400 bg-blue-600 text-white"
                          : "dark:text-gray-500 dark:hover:text-gray-200 text-gray-400 hover:text-gray-700"
                      }`}
                    >{d}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs dark:text-gray-500 text-gray-400 mb-1.5 block">Question Count</label>
                <div className="flex gap-2">
                  {["25", "50", "75", "100"].map(n => (
                    <button key={n} onClick={() => setQCount(n)}
                      className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all ${
                        qCount === n
                          ? "dark:bg-cyan-400/18 dark:text-cyan-400 dark:border dark:border-cyan-400/28 bg-blue-600 text-white border border-transparent"
                          : "dark:bg-white/3 dark:text-gray-500 dark:border dark:border-white/6 bg-gray-50 text-gray-500 border border-gray-200"
                      }`}
                    >{n}</button>
                  ))}
                </div>
              </div>
              <button onClick={handleGenerate} disabled={generating}
                className="w-full py-3 rounded-xl text-sm font-medium dark:bg-gradient-to-r dark:from-cyan-500/18 dark:to-blue-500/18 dark:border dark:border-cyan-400/25 dark:text-cyan-400 dark:hover:from-cyan-500/26 bg-blue-600 hover:bg-blue-700 text-white transition-all flex items-center justify-center gap-2 cyber-glow"
              >
                {generating ? (
                  <><div className="w-4 h-4 border-2 dark:border-cyan-400/35 border-white/35 dark:border-t-cyan-400 border-t-white rounded-full animate-spin" />Generating with AI...</>
                ) : (
                  <><Sparkles size={13} />Generate Question Paper</>
                )}
              </button>
              {generated && (
                <div className="dark:bg-green-500/8 dark:border dark:border-green-500/18 bg-green-50 border border-green-200 rounded-xl p-3">
                  <div className="flex items-center gap-2 mb-1">
                    <CheckCircle size={12} className="dark:text-green-400 text-green-600" />
                    <span className="text-xs font-medium dark:text-green-400 text-green-600">Paper Generated!</span>
                  </div>
                  <p className="text-xs dark:text-gray-500 text-gray-400">{qCount} questions · {difficulty} · Pending review</p>
                  <button className="text-xs dark:text-cyan-400 text-blue-600 mt-1.5 hover:underline">Review → Encrypt → Publish</button>
                </div>
              )}
            </div>

            <div className="mt-5 pt-5 dark:border-t dark:border-white/5 border-t border-gray-100 space-y-3">
              <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider">SECURITY STATUS</p>
              {[
                { label: "AES-256 Encryption", status: "Ready", icon: Lock, ok: true },
                { label: "Blockchain Anchoring", status: "Live", icon: Database, ok: true },
                { label: "Tamper Seal", status: generated ? "Sealed" : "Pending", icon: Shield, ok: generated },
                { label: "Paper Release", status: "3 days", icon: Clock, ok: false },
              ].map(s => (
                <div key={s.label} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <s.icon size={11} className={s.ok ? "dark:text-green-400 text-green-500" : "dark:text-gray-600 text-gray-400"} />
                    <span className="text-xs dark:text-gray-400 text-gray-500">{s.label}</span>
                  </div>
                  <span className={`text-xs font-mono-jb ${s.ok ? "dark:text-green-400 text-green-600" : "dark:text-yellow-400 text-yellow-600"}`}>{s.status}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Student Analytics */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-2">
                <BarChart3 size={15} className="dark:text-cyan-400 text-blue-600" />
                <h3 className="font-medium dark:text-white text-gray-900">Student Analytics</h3>
              </div>
              <span className="text-xs dark:text-gray-500 text-gray-400">Batch 2026-CS</span>
            </div>
            <ResponsiveContainer width="100%" height={140}>
              <BarChart data={quizScores}>
                <CartesianGrid key="grid" strokeDasharray="3 3" stroke="rgba(128,128,180,.07)" />
                <XAxis key="xaxis" dataKey="name" tick={{ fill: "#6b7280", fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis key="yaxis" tick={{ fill: "#6b7280", fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip key="tooltip" contentStyle={{ background: "#0d0d1a", border: "1px solid rgba(0,229,255,.2)", fontSize: 11, borderRadius: 8 }} />
                <Bar key="bar" dataKey="score" fill="#00e5ff" radius={[3, 3, 0, 0]} opacity={0.85} />
              </BarChart>
            </ResponsiveContainer>

            <div className="mt-5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider">INDIVIDUAL PERFORMANCE</p>
                <button className="text-xs dark:text-cyan-400 text-blue-600 hover:underline">View all</button>
              </div>
              <div className="space-y-2.5">
                {students.map(s => (
                  <div key={s.name} className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-lg dark:bg-white/5 bg-gray-100 flex items-center justify-center text-xs font-bold dark:text-gray-400 text-gray-600 flex-shrink-0 font-orbitron">
                      {s.name.split(" ").map(n => n[0]).join("")}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-1">
                        <p className="text-xs font-medium dark:text-gray-200 text-gray-800 truncate">{s.name}</p>
                        <span className={`text-xs font-bold font-orbitron ml-2 flex-shrink-0 ${
                          s.score >= 85 ? "dark:text-green-400 text-green-600" :
                          s.score >= 65 ? "dark:text-yellow-400 text-yellow-600" :
                          "dark:text-red-400 text-red-500"
                        }`}>{s.score}%</span>
                      </div>
                      <div className="h-1 dark:bg-white/5 bg-gray-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${
                          s.score >= 85 ? "bg-green-400" : s.score >= 65 ? "bg-yellow-400" : "bg-red-400"
                        }`} style={{ width: `${s.progress}%` }} />
                      </div>
                    </div>
                    <span className={`text-xs px-1.5 py-0.5 rounded-full flex-shrink-0 ${
                      s.risk === "Low" ? "dark:bg-green-500/14 dark:text-green-400 bg-green-50 text-green-600" :
                      s.risk === "Medium" ? "dark:bg-yellow-500/14 dark:text-yellow-400 bg-yellow-50 text-yellow-600" :
                      "dark:bg-red-500/14 dark:text-red-400 bg-red-50 text-red-600"
                    }`}>{s.risk}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right panel */}
          <div className="space-y-4">
            {/* Blockchain monitor */}
            <div className="card p-5">
              <div className="flex items-center gap-2 mb-4">
                <Network size={14} className="dark:text-cyan-400 text-blue-600" />
                <h3 className="font-medium text-sm dark:text-white text-gray-900">Blockchain Integrity</h3>
                <span className="ml-auto w-2 h-2 rounded-full bg-green-400 neon-pulse" />
              </div>
              <div className="space-y-2.5 mb-4">
                {[
                  { label: "Node Status", val: "12/12 Online" },
                  { label: "Last Block", val: "#18,492,815" },
                  { label: "Hash Rate", val: "1.2 TH/s" },
                  { label: "Papers Secured", val: "1,247" },
                  { label: "Chain Integrity", val: "100%" },
                ].map(item => (
                  <div key={item.label} className="flex justify-between">
                    <span className="text-xs dark:text-gray-500 text-gray-400">{item.label}</span>
                    <span className="text-xs font-mono-jb dark:text-cyan-400 text-blue-600">{item.val}</span>
                  </div>
                ))}
              </div>
              <ResponsiveContainer width="100%" height={65}>
                <LineChart data={blockchainTrend}>
                  <Line key="line" type="monotone" dataKey="v" stroke="#00e5ff" strokeWidth={2} dot={false} />
                  <Tooltip key="tooltip" contentStyle={{ background: "#0d0d1a", border: "none", fontSize: 10, borderRadius: 6 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Paper release */}
            <div className="card p-5">
              <div className="flex items-center gap-2 mb-4">
                <Key size={14} className="dark:text-red-400 text-red-500" />
                <h3 className="font-medium text-sm dark:text-white text-gray-900">Paper Release Control</h3>
              </div>
              <div className="dark:bg-red-500/6 dark:border dark:border-red-500/15 bg-red-50 border border-red-100 rounded-xl p-3.5 mb-4">
                <p className="text-xs font-medium dark:text-red-300 text-red-700 mb-0.5">Final CS Exam 2026</p>
                <p className="text-xs dark:text-gray-500 text-gray-400">Scheduled: May 24, 2026 · 09:00 AM</p>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Lock size={10} className="dark:text-red-400 text-red-500" />
                  <span className="text-xs dark:text-red-400 text-red-500 font-mono-jb">LOCKED · 3 days remaining</span>
                </div>
              </div>
              <div className="space-y-2">
                <button className="w-full py-2.5 rounded-xl text-xs dark:bg-white/3 dark:border dark:border-white/8 dark:text-gray-400 bg-gray-50 border border-gray-200 text-gray-500 hover:dark:text-white hover:text-gray-900 transition-all">
                  Preview Encrypted Paper
                </button>
                <button className="w-full py-2.5 rounded-xl text-xs dark:bg-red-500/10 dark:border dark:border-red-500/18 dark:text-red-400 bg-red-50 border border-red-200 text-red-600 hover:dark:bg-red-500/18 hover:bg-red-100 transition-all">
                  Emergency Release Override
                </button>
                <button className="w-full py-2.5 rounded-xl text-xs dark:bg-cyan-400/10 dark:border dark:border-cyan-400/18 dark:text-cyan-400 bg-blue-50 border border-blue-200 text-blue-600 hover:dark:bg-cyan-400/18 hover:bg-blue-100 transition-all flex items-center justify-center gap-2">
                  <Settings size={11} />Configure Release Settings
                </button>
              </div>
            </div>

            {/* Quick stats */}
            <div className="card p-4">
              <p className="text-xs dark:text-gray-500 text-gray-400 font-orbitron tracking-wider mb-3">QUICK STATS</p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: "Papers Generated", val: "47", color: "cyan" },
                  { label: "Certs Issued", val: "1.2K", color: "cyan" },
                  { label: "At-Risk Students", val: "12", color: "red" },
                  { label: "Avg Class Score", val: "76%", color: "cyan" },
                ].map(s => (
                  <div key={s.label} className="dark:bg-white/3 bg-gray-50 rounded-xl p-3 text-center">
                    <p className={`font-orbitron font-bold text-lg ${s.color === "cyan" ? "dark:text-cyan-400 text-blue-600" : "dark:text-red-400 text-red-500"}`}>{s.val}</p>
                    <p className="text-xs dark:text-gray-500 text-gray-400 mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Pomodoro ─────────────────────────────────────────────────────────────────
type PomodoroMode = "work" | "short" | "long";

const POMO_COLORS = ["#00e5ff", "#f87171", "#c084fc", "#4ade80", "#facc15", "#fb923c"];

function fmt(secs: number) {
  const m = Math.floor(secs / 60).toString().padStart(2, "0");
  const s = (secs % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

function PomodoroPage() {
  const [workDur,    setWorkDur]    = useState(25);
  const [shortBreak, setShortBreak] = useState(5);
  const [mode,   setMode]   = useState<PomodoroMode>("work");
  const [secs,   setSecs]   = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [cyclePos, setCyclePos] = useState(0); // 0-3 position in 4-pomo cycle
  const [subject,  setSubject]  = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [records,  setRecords]  = useState<PomodoroRecord[]>([]);
  const [showSettings, setShowSettings] = useState(false);

  // Keep fresh state accessible inside interval
  const ref = useRef({ mode, workDur, shortBreak, subject, subtopic, cyclePos });
  useEffect(() => { ref.current = { mode, workDur, shortBreak, subject, subtopic, cyclePos }; });

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSecs(s => {
        if (s > 1) return s - 1;
        // Completed — schedule side-effects outside render
        setTimeout(() => {
          const { mode, workDur, shortBreak, subject, subtopic, cyclePos } = ref.current;
          setRunning(false);
          if (mode === "work") {
            setRecords(prev => [...prev, {
              id: genId(), subject: subject || "Unnamed", subtopic: subtopic || "—",
              completedAt: Date.now(), durationMins: workDur, sessionNum: prev.length + 1,
            }]);
            const nextCycle = (cyclePos + 1) % 4;
            setCyclePos(nextCycle);
            if (nextCycle === 0) { setMode("long");  setSecs(15 * 60); }
            else                 { setMode("short"); setSecs(shortBreak * 60); }
          } else {
            setMode("work"); setSecs(workDur * 60);
          }
        }, 0);
        return 0;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  function startPause() { setRunning(r => !r); }
  function reset() {
    setRunning(false);
    setSecs(mode === "work" ? workDur * 60 : mode === "short" ? shortBreak * 60 : 15 * 60);
  }
  function skip() {
    setRunning(false);
    if (mode === "work") {
      const next = (cyclePos + 1) % 4;
      setCyclePos(next);
      if (next === 0) { setMode("long");  setSecs(15 * 60); }
      else            { setMode("short"); setSecs(shortBreak * 60); }
    } else {
      setMode("work"); setSecs(workDur * 60);
    }
  }

  const totalSecs = mode === "work" ? workDur * 60 : mode === "short" ? shortBreak * 60 : 15 * 60;
  const progress  = totalSecs > 0 ? 1 - secs / totalSecs : 0;
  const circumference = 2 * Math.PI * 90;

  // Chart data
  const chartData = records.map(r => ({ name: `#${r.sessionNum}`, minutes: r.durationMins, subject: r.subject }));

  // Subject totals
  const subjectTotals: Record<string, number> = {};
  records.forEach(r => { subjectTotals[r.subject] = (subjectTotals[r.subject] ?? 0) + r.durationMins; });
  const subjectList = Object.entries(subjectTotals).sort((a, b) => b[1] - a[1]);

  const modeLabel  = mode === "work" ? "FOCUS" : mode === "short" ? "SHORT BREAK" : "LONG BREAK";
  const modeColor  = mode === "work" ? "#00e5ff" : mode === "short" ? "#4ade80" : "#c084fc";
  const modeDark   = mode === "work" ? "dark:text-cyan-400 text-blue-600" : mode === "short" ? "dark:text-green-400 text-green-600" : "dark:text-purple-400 text-purple-600";

  return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff]">
      <div className="max-w-5xl mx-auto px-4 py-10">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl dark:bg-cyan-400/15 bg-blue-100 flex items-center justify-center">
              <Timer size={15} className="dark:text-cyan-400 text-blue-600" />
            </div>
            <div>
              <h1 className="font-orbitron text-lg dark:text-white text-gray-900 tracking-wide">POMODORO</h1>
              <p className="text-xs dark:text-gray-500 text-gray-400">Focus timer with session tracking</p>
            </div>
          </div>
          <button
            onClick={() => setShowSettings(s => !s)}
            className="text-xs dark:text-gray-500 text-gray-400 hover:dark:text-white hover:text-gray-900 flex items-center gap-1.5 transition-colors"
          >
            <Settings size={13} />{showSettings ? "Hide" : "Settings"}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1fr] gap-8">

          {/* ── LEFT: Timer ── */}
          <div className="space-y-5">

            {/* Settings panel */}
            {showSettings && (
              <div className="card p-4 space-y-4">
                <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider">Timer Settings</p>
                {[
                  { label: "Focus",       val: workDur,    set: setWorkDur,    min: 5, max: 60 },
                  { label: "Short Break", val: shortBreak, set: setShortBreak, min: 1, max: 15 },
                ].map(({ label, val, set, min, max }) => (
                  <div key={label}>
                    <div className="flex justify-between text-xs mb-1.5">
                      <span className="dark:text-gray-400 text-gray-500">{label}</span>
                      <span className="font-orbitron font-bold dark:text-white text-gray-900">{val}m</span>
                    </div>
                    <input type="range" min={min} max={max} step={1} value={val}
                      onChange={e => { set(Number(e.target.value)); if (!running) reset(); }}
                      className="w-full h-1.5 rounded-full appearance-none cursor-pointer"
                      style={{ accentColor: modeColor }}
                    />
                  </div>
                ))}
              </div>
            )}

            {/* Cycle dots */}
            <div className="flex items-center justify-center gap-2.5">
              {[0, 1, 2, 3].map(i => (
                <div key={i} className={`rounded-full transition-all duration-300 ${
                  i < cyclePos ? "w-3 h-3 dark:bg-cyan-400 bg-blue-500"
                  : i === cyclePos && mode === "work" ? "w-4 h-4 ring-2 ring-offset-2 dark:ring-cyan-400 ring-blue-500 dark:ring-offset-[#050508] ring-offset-[#f8faff] dark:bg-cyan-400/30 bg-blue-200"
                  : "w-3 h-3 dark:bg-white/12 bg-gray-200"
                }`} />
              ))}
              <span className="text-xs dark:text-gray-500 text-gray-400 ml-1 font-orbitron">{cyclePos + 1}/4</span>
            </div>

            {/* SVG ring timer */}
            <div className="flex flex-col items-center">
              <div className="relative">
                <svg width="220" height="220" className="rotate-[-90deg]">
                  {/* Track */}
                  <circle cx="110" cy="110" r="90" fill="none" strokeWidth="6"
                    className="dark:stroke-white/6 stroke-gray-200" />
                  {/* Progress arc */}
                  <circle cx="110" cy="110" r="90" fill="none" strokeWidth="6"
                    stroke={modeColor}
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - progress)}
                    strokeLinecap="round"
                    style={{ transition: "stroke-dashoffset 0.8s ease, stroke 0.3s" }}
                  />
                  {/* Glow */}
                  <circle cx="110" cy="110" r="90" fill="none" strokeWidth="14"
                    stroke={modeColor}
                    strokeDasharray={circumference}
                    strokeDashoffset={circumference * (1 - progress)}
                    strokeLinecap="round"
                    opacity="0.12"
                    style={{ transition: "stroke-dashoffset 0.8s ease" }}
                  />
                </svg>
                {/* Inner content */}
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className={`text-[10px] font-orbitron font-bold tracking-[0.2em] mb-1 ${modeDark}`}>{modeLabel}</span>
                  <span className="font-orbitron text-4xl font-bold dark:text-white text-gray-900 tabular-nums">{fmt(secs)}</span>
                  <span className="text-xs dark:text-gray-500 text-gray-400 mt-1">{Math.round(progress * 100)}%</span>
                </div>
              </div>
            </div>

            {/* Controls */}
            <div className="flex items-center justify-center gap-3">
              <button onClick={reset}
                className="w-10 h-10 rounded-xl dark:bg-white/5 bg-gray-100 flex items-center justify-center dark:text-gray-400 text-gray-500 hover:dark:bg-white/10 hover:bg-gray-200 transition-all"
              ><RotateCcw size={15} /></button>

              <button onClick={startPause}
                className="w-16 h-16 rounded-2xl font-medium text-base transition-all flex items-center justify-center gap-2 cyber-glow"
                style={{ background: modeColor + "22", border: `1.5px solid ${modeColor}44`, color: modeColor }}
              >
                {running ? <Pause size={22} /> : <Play size={22} />}
              </button>

              <button onClick={skip}
                className="w-10 h-10 rounded-xl dark:bg-white/5 bg-gray-100 flex items-center justify-center dark:text-gray-400 text-gray-500 hover:dark:bg-white/10 hover:bg-gray-200 transition-all"
              ><SkipForward size={15} /></button>
            </div>

            {/* Subject inputs */}
            <div className="card p-4 space-y-3">
              <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider">Current Task</p>
              <input value={subject} onChange={e => setSubject(e.target.value)}
                placeholder="Subject (e.g. Mathematics)"
                className="w-full dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2.5 text-xs dark:text-white text-gray-800 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all"
              />
              <input value={subtopic} onChange={e => setSubtopic(e.target.value)}
                placeholder="Subtopic (e.g. Calculus)"
                className="w-full dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2.5 text-xs dark:text-white text-gray-800 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all"
              />
            </div>
          </div>

          {/* ── RIGHT: Progress ── */}
          <div className="space-y-5">

            {/* Stats row */}
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: "Sessions",      val: records.length.toString(),                                   color: "cyan" },
                { label: "Focus Time",    val: `${records.reduce((a, r) => a + r.durationMins, 0)}m`,        color: "white" },
                { label: "Longest Streak", val: `${Math.max(0, ...Object.values(subjectTotals))}m`,          color: "white" },
              ].map(s => (
                <div key={s.label} className="card p-3.5 text-center">
                  <p className={`font-orbitron font-bold text-xl mb-0.5 ${s.color === "cyan" ? "dark:text-cyan-400 text-blue-600" : "dark:text-white text-gray-900"}`}>{s.val}</p>
                  <p className="text-[10px] dark:text-gray-500 text-gray-400 uppercase tracking-wider">{s.label}</p>
                </div>
              ))}
            </div>

            {/* Session progress chart */}
            <div className="card p-4">
              <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider mb-4">Session Progress</p>
              {records.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center">
                  <div className="w-12 h-12 rounded-2xl dark:bg-cyan-400/10 bg-blue-50 flex items-center justify-center mb-3">
                    <Timer size={20} className="dark:text-cyan-400/40 text-blue-300" />
                  </div>
                  <p className="text-xs dark:text-gray-600 text-gray-400">Complete a session to see your progress chart</p>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={160}>
                  <BarChart data={chartData} barSize={records.length > 10 ? 8 : 18} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                    <CartesianGrid key="grid" strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                    <XAxis key="xaxis" dataKey="name" tick={{ fontSize: 9, fill: "#6b7280", fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
                    <YAxis key="yaxis" tick={{ fontSize: 9, fill: "#6b7280" }} axisLine={false} tickLine={false} unit="m" />
                    <Tooltip
                      key="tooltip"
                      contentStyle={{ background: "#0d0d1a", border: "1px solid rgba(0,229,255,0.15)", borderRadius: 12, fontSize: 11, color: "#e2e2f2" }}
                      formatter={(v: number, _: string, entry: { payload: { subject: string } }) => [`${v}m — ${entry.payload.subject}`, "Session"]}
                      cursor={{ fill: "rgba(0,229,255,0.05)" }}
                    />
                    <Bar key="bar" dataKey="minutes" radius={[4, 4, 0, 0]}>
                      {chartData.map((entry, i) => {
                        const subIdx = subjectList.findIndex(([s]) => s === entry.subject);
                        return <Cell key={i} fill={POMO_COLORS[Math.max(0, subIdx) % POMO_COLORS.length]} />;
                      })}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Subject breakdown */}
            {subjectList.length > 0 && (
              <div className="card p-4">
                <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider mb-3">Focus by Subject</p>
                <div className="space-y-3">
                  {subjectList.map(([subj, mins], i) => {
                    const total = records.reduce((a, r) => a + r.durationMins, 0);
                    const pct = total > 0 ? Math.round((mins / total) * 100) : 0;
                    const color = POMO_COLORS[i % POMO_COLORS.length];
                    return (
                      <div key={subj}>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-xs dark:text-gray-300 text-gray-600 truncate">{subj}</span>
                          <span className="text-xs font-orbitron font-bold dark:text-white text-gray-800 ml-2 flex-shrink-0">{mins}m · {pct}%</span>
                        </div>
                        <div className="h-1.5 rounded-full dark:bg-white/5 bg-gray-100 overflow-hidden">
                          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${pct}%`, background: color }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Session log */}
            {records.length > 0 && (
              <div className="card p-4">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs dark:text-gray-400 text-gray-500 font-semibold uppercase tracking-wider">Session Log</p>
                  <button onClick={() => setRecords([])}
                    className="text-xs dark:text-gray-600 text-gray-400 hover:dark:text-red-400 hover:text-red-500 transition-colors flex items-center gap-1"
                  ><Trash2 size={11} />Clear</button>
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto scrollbar-hide">
                  {[...records].reverse().map((r, i) => (
                    <div key={r.id} className={`flex items-center justify-between text-xs py-2 px-3 rounded-xl ${
                      i === 0 ? "dark:bg-cyan-400/8 dark:border dark:border-cyan-400/15 bg-blue-50 border border-blue-100" : "dark:bg-white/3 bg-gray-50"
                    }`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-orbitron text-[10px] dark:text-gray-500 text-gray-400 flex-shrink-0">#{r.sessionNum}</span>
                        <span className="dark:text-gray-300 text-gray-700 truncate">{r.subject}</span>
                        {r.subtopic !== "—" && (
                          <span className="dark:text-gray-500 text-gray-400 truncate">· {r.subtopic}</span>
                        )}
                      </div>
                      <span className="font-orbitron text-[10px] font-bold dark:text-cyan-400 text-blue-600 flex-shrink-0 ml-2">{r.durationMins}m</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Panic Mode ───────────────────────────────────────────────────────────────

const PANIC_KEY = "nl_panic_v1";
const PANIC_DONE_KEY = "nl_panic_done_v1";

function loadPanicSaved(): { daysLeft: number; hoursDay: number; weakTopics: string[] } | null {
  try { const r = localStorage.getItem(PANIC_KEY); return r ? JSON.parse(r) : null; } catch { return null; }
}
function loadPanicDone(): Set<number> {
  try { const r = localStorage.getItem(PANIC_DONE_KEY); return r ? new Set(JSON.parse(r) as number[]) : new Set(); } catch { return new Set(); }
}

function PanicModePage({ setPage }: { setPage: (p: Page) => void }) {
  const saved = loadPanicSaved();
  const [step, setStep] = useState(() => saved ? 1 : 0);
  const [daysLeft, setDaysLeft] = useState(() => saved?.daysLeft ?? 3);
  const [hoursDay, setHoursDay] = useState(() => saved?.hoursDay ?? 6);
  const [weakSel, setWeakSel] = useState<Set<string>>(() => saved ? new Set(saved.weakTopics) : new Set(["Data Structures", "Algorithms"]));
  const [doneDays, setDoneDays] = useState<Set<number>>(loadPanicDone);

  function toggleWeak(t: string) {
    setWeakSel(prev => { const n = new Set(prev); n.has(t) ? n.delete(t) : n.add(t); return n; });
  }
  function toggleDoneDay(d: number) {
    setDoneDays(prev => {
      const n = new Set(prev);
      n.has(d) ? n.delete(d) : n.add(d);
      localStorage.setItem(PANIC_DONE_KEY, JSON.stringify([...n]));
      return n;
    });
  }
  function clearPanicPlan() {
    localStorage.removeItem(PANIC_KEY);
    localStorage.removeItem(PANIC_DONE_KEY);
    setStep(0);
    setDaysLeft(3);
    setHoursDay(6);
    setWeakSel(new Set(["Data Structures", "Algorithms"]));
    setDoneDays(new Set());
  }

  const urgency = daysLeft <= 1 ? "CRITICAL" : daysLeft <= 3 ? "URGENT" : daysLeft <= 7 ? "HIGH" : "MODERATE";
  const urgencyColor = daysLeft <= 1 ? "#ff1744" : daysLeft <= 3 ? "#ff1744" : daysLeft <= 7 ? "#fb923c" : "#facc15";

  const weakTopics = [...weakSel];
  const totalHrs = daysLeft * hoursDay;
  const perTopic = weakTopics.length > 0 ? Math.floor(totalHrs / weakTopics.length) : 0;

  const dayPlan: { day: number; tasks: { topic: string; activity: string; hrs: number }[] }[] = [];
  for (let d = 0; d < Math.min(daysLeft, 7); d++) {
    const tasks = weakTopics.map((t, i) => ({
      topic: t,
      activity: d === 0 ? "Core concepts + flashcards" : d < daysLeft - 1 ? "Practice problems + review" : "Mock questions + weak spot drill",
      hrs: Math.floor(hoursDay / Math.max(1, weakTopics.length)),
    }));
    dayPlan.push({ day: d + 1, tasks });
  }

  const tips = [
    "Use spaced repetition — review yesterday's notes first",
    "Pomodoro 25/5 cycles — do not exceed 4 continuous hours",
    "Prioritize understanding over memorisation",
    "Attempt previous year questions for pattern recognition",
    "Sleep 6+ hours — sleep deprivation kills retention by 40%",
  ];

  if (step === 0) return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full dark:bg-red-500/12 dark:border dark:border-red-500/25 bg-red-50 border border-red-200 text-xs font-orbitron font-bold dark:text-red-400 text-red-600 mb-5 tracking-widest red-glow">
            <AlertCircle size={11} />PANIC MODE ACTIVATED
          </div>
          <h1 className="font-orbitron text-3xl dark:text-white text-gray-900 tracking-wide mb-2">EMERGENCY</h1>
          <h2 className="font-orbitron text-3xl mb-4" style={{ color: urgencyColor }}>STUDY PLAN</h2>
          <p className="text-sm dark:text-gray-400 text-gray-500">Generate a last-minute study strategy optimised for maximum retention under time pressure.</p>
        </div>

        <div className="space-y-4">
          {/* Days left */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-semibold dark:text-white text-gray-900">Days Until Exam</label>
              <span className="font-orbitron font-black text-2xl" style={{ color: urgencyColor }}>{daysLeft}d</span>
            </div>
            <input type="range" min={1} max={14} step={1} value={daysLeft}
              onChange={e => setDaysLeft(Number(e.target.value))}
              className="w-full h-2 rounded-full appearance-none cursor-pointer mb-3"
              style={{ accentColor: urgencyColor }}
            />
            <div className="flex justify-between text-[10px] dark:text-gray-600 text-gray-400">
              {["1d", "3d", "7d", "14d"].map(x => <span key={x}>{x}</span>)}
            </div>
            <div className="mt-3 flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: urgencyColor + "14", border: `1px solid ${urgencyColor}30` }}>
              <AlertCircle size={11} style={{ color: urgencyColor }} />
              <span className="text-xs font-orbitron font-bold" style={{ color: urgencyColor }}>{urgency}</span>
              <span className="text-xs dark:text-gray-400 text-gray-500 ml-1">— {daysLeft <= 1 ? "All-nighter protocol" : daysLeft <= 3 ? "Maximum intensity mode" : daysLeft <= 7 ? "Accelerated revision" : "Focused preparation"}</span>
            </div>
          </div>

          {/* Study hours per day */}
          <div className="card p-5">
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-semibold dark:text-white text-gray-900">Available Hours / Day</label>
              <span className="font-orbitron font-black text-2xl dark:text-cyan-400 text-blue-600">{hoursDay}h</span>
            </div>
            <input type="range" min={1} max={14} step={0.5} value={hoursDay}
              onChange={e => setHoursDay(Number(e.target.value))}
              className="w-full h-2 rounded-full appearance-none cursor-pointer"
              style={{ accentColor: "#00e5ff" }}
            />
          </div>

          {/* Weak topics */}
          <div className="card p-5">
            <label className="text-sm font-semibold dark:text-white text-gray-900 block mb-1">Select Weak Topics</label>
            <p className="text-xs dark:text-gray-500 text-gray-400 mb-3">These will be prioritised in your emergency plan</p>
            <div className="flex flex-wrap gap-2">
              {panicTopics.map(t => (
                <button key={t} onClick={() => toggleWeak(t)}
                  className={`px-3 py-1.5 rounded-full text-xs border font-medium transition-all ${
                    weakSel.has(t)
                      ? "dark:bg-red-500/20 dark:border-red-500/40 dark:text-red-400 bg-red-100 border-red-400 text-red-700"
                      : "dark:bg-white/4 dark:border-white/10 dark:text-gray-400 bg-gray-100 border-gray-200 text-gray-500 hover:dark:bg-white/8"
                  }`}>{t}</button>
              ))}
            </div>
          </div>

          {/* Summary */}
          {weakTopics.length > 0 && (
            <div className="flex items-center justify-between px-4 py-3 rounded-2xl dark:border border-dashed" style={{ borderColor: urgencyColor + "44", background: urgencyColor + "09" }}>
              <span className="text-xs dark:text-gray-400 text-gray-500">
                <span className="font-bold dark:text-white text-gray-900">{totalHrs}h</span> total · <span className="font-bold" style={{ color: urgencyColor }}>{perTopic}h</span> per topic
              </span>
              <span className="text-xs font-orbitron" style={{ color: urgencyColor }}>{weakTopics.length} topics selected</span>
            </div>
          )}

          <button onClick={() => {
            localStorage.setItem(PANIC_KEY, JSON.stringify({ daysLeft, hoursDay, weakTopics }));
            localStorage.removeItem(PANIC_DONE_KEY);
            setDoneDays(new Set());
            setStep(1);
          }} disabled={weakTopics.length === 0}
            className="w-full py-5 rounded-2xl font-orbitron font-bold text-sm tracking-widest red-glow transition-all flex items-center justify-center gap-3 disabled:opacity-35 disabled:cursor-not-allowed"
            style={{ background: urgencyColor + "18", border: `1.5px solid ${urgencyColor}44`, color: urgencyColor }}>
            <ZapIcon size={18} />GENERATE EMERGENCY PLAN
          </button>
        </div>
      </div>
    </div>
  );

  // Step 1: Emergency plan
  return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff]">
      <div className="max-w-4xl mx-auto px-4 py-10">

        {/* Hero */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full dark:bg-red-500/12 dark:border dark:border-red-500/25 bg-red-50 border border-red-200 text-xs font-orbitron font-bold dark:text-red-400 text-red-600 mb-5 tracking-widest red-glow">
            <AlertCircle size={11} />EMERGENCY PLAN GENERATED
          </div>
          <h1 className="font-orbitron text-4xl font-black mb-2" style={{ color: urgencyColor }}>
            {daysLeft}D {hoursDay}H/DAY
          </h1>
          <p className="text-sm dark:text-gray-400 text-gray-500">{weakTopics.length} topics · {totalHrs}h total · {urgency} urgency</p>
        </div>

        {/* Urgency card */}
        <div className="rounded-2xl p-5 mb-6 border" style={{ background: urgencyColor + "0d", borderColor: urgencyColor + "40" }}>
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: urgencyColor + "20", border: `1px solid ${urgencyColor}44` }}>
              <AlertCircle size={18} style={{ color: urgencyColor }} />
            </div>
            <div>
              <p className="font-orbitron font-black text-lg" style={{ color: urgencyColor }}>{urgency} PROTOCOL</p>
              <p className="text-xs dark:text-gray-400 text-gray-500">{daysLeft <= 3 ? "Maximise every available hour" : "Structured acceleration plan"}</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {[{ l: "Days", v: daysLeft.toString() }, { l: "Daily Hrs", v: `${hoursDay}h` }, { l: "Topics", v: weakTopics.length.toString() }].map(s => (
              <div key={s.l} className="text-center">
                <p className="font-orbitron font-black text-2xl" style={{ color: urgencyColor }}>{s.v}</p>
                <p className="text-[10px] dark:text-gray-500 text-gray-400 uppercase tracking-wider">{s.l}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Priority topics */}
        <div className="card p-5 mb-5">
          <h3 className="text-sm font-semibold dark:text-white text-gray-900 mb-4 flex items-center gap-2">
            <Target size={14} style={{ color: urgencyColor }} />Priority Topics
          </h3>
          <div className="space-y-3">
            {weakTopics.map((t, i) => {
              const vids = videoRecs[t] ?? [];
              const hrsForThis = Math.max(1, Math.floor(hoursDay / weakTopics.length));
              return (
                <div key={t} className="rounded-xl p-4 border dark:border-white/6 border-gray-100 dark:bg-white/3 bg-gray-50">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-orbitron text-xs font-bold" style={{ color: urgencyColor }}>#{i + 1}</span>
                      <span className="text-sm font-semibold dark:text-white text-gray-900">{t}</span>
                    </div>
                    <span className="text-xs font-orbitron font-bold dark:text-white text-gray-900">{hrsForThis}h/day</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {["Concepts", "MCQs", "Past Papers"].map(tag => (
                      <span key={tag} className="px-2 py-0.5 rounded-full text-[10px] dark:bg-white/5 bg-gray-200 dark:text-gray-400 text-gray-500 border dark:border-white/8 border-gray-300">{tag}</span>
                    ))}
                  </div>
                  {vids.length > 0 && (
                    <div className="flex items-center gap-2 mt-2 pt-2 dark:border-t dark:border-white/5 border-t border-gray-100">
                      <Video size={10} className="dark:text-red-400 text-red-500 flex-shrink-0" />
                      <span className="text-[10px] dark:text-gray-400 text-gray-500 truncate">{vids[0].title} · {vids[0].duration} · {vids[0].channel}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Day-by-day schedule */}
        <div className="card p-5 mb-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold dark:text-white text-gray-900 flex items-center gap-2">
              <Calendar size={14} className="dark:text-cyan-400 text-blue-600" />Day-by-Day Schedule
            </h3>
            <span className="text-xs dark:text-gray-500 text-gray-400">{doneDays.size}/{dayPlan.length} completed</span>
          </div>
          {/* Progress bar */}
          <div className="h-1.5 rounded-full dark:bg-white/8 bg-gray-100 mb-4 overflow-hidden">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${dayPlan.length > 0 ? (doneDays.size / dayPlan.length) * 100 : 0}%`, background: urgencyColor }} />
          </div>
          <div className="space-y-3">
            {dayPlan.map(({ day, tasks }) => {
              const isDone = doneDays.has(day);
              return (
                <div key={day} className={`rounded-xl p-4 border transition-all ${
                  isDone
                    ? "dark:bg-green-500/6 dark:border-green-500/20 bg-green-50 border-green-200 opacity-70"
                    : day === 1
                    ? "dark:bg-red-500/8 dark:border-red-500/22 bg-red-50 border-red-200"
                    : day === daysLeft
                    ? "dark:bg-yellow-500/8 dark:border-yellow-500/22 bg-yellow-50 border-yellow-200"
                    : "dark:bg-white/3 dark:border-white/8 border-gray-100"
                }`}>
                  <div className="flex items-center justify-between mb-2">
                    <p className={`text-xs font-orbitron font-bold ${isDone ? "dark:text-green-400 text-green-600 line-through" : "dark:text-white text-gray-900"}`}>
                      DAY {day} {isDone ? "· DONE" : day === 1 ? "· START STRONG" : day === daysLeft ? "· FINAL PUSH" : ""}
                    </p>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] dark:text-gray-500 text-gray-400">{hoursDay}h total</span>
                      <button onClick={() => toggleDoneDay(day)}
                        className={`text-[10px] px-2 py-0.5 rounded-full border font-medium transition-all ${
                          isDone
                            ? "dark:bg-green-500/15 dark:border-green-500/30 dark:text-green-400 bg-green-100 border-green-300 text-green-700"
                            : "dark:bg-white/5 dark:border-white/12 dark:text-gray-400 border-gray-200 text-gray-500 hover:dark:border-white/25"
                        }`}>{isDone ? "✓ Done" : "Mark Done"}</button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    {tasks.map(task => (
                      <div key={task.topic} className="flex items-center justify-between text-xs">
                        <span className={isDone ? "dark:text-gray-500 text-gray-400" : "dark:text-gray-300 text-gray-600"}>{task.topic}</span>
                        <span className="dark:text-gray-500 text-gray-400 flex items-center gap-1.5">
                          <span className="dark:text-gray-400 text-gray-500">{task.activity}</span>
                          <span className="font-orbitron font-bold dark:text-white text-gray-800">{task.hrs}h</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Survival tips */}
        <div className="card p-5 mb-6">
          <h3 className="text-sm font-semibold dark:text-white text-gray-900 mb-4 flex items-center gap-2">
            <Lightbulb size={14} className="dark:text-yellow-400 text-yellow-500" />Survival Tips
          </h3>
          <div className="space-y-2">
            {tips.map((tip, i) => (
              <div key={i} className="flex items-start gap-3 text-xs">
                <span className="font-orbitron font-bold dark:text-yellow-400 text-yellow-600 flex-shrink-0 mt-0.5">{String(i + 1).padStart(2, "0")}</span>
                <span className="dark:text-gray-300 text-gray-600">{tip}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 mb-4">
          <button onClick={() => setPage("timetable")}
            className="flex-[2] py-3.5 rounded-2xl text-sm font-semibold transition-all flex items-center justify-center gap-2"
            style={{ background: urgencyColor + "18", border: `1.5px solid ${urgencyColor}44`, color: urgencyColor }}>
            <Calendar size={14} />Build Full Timetable
          </button>
        </div>
        <button onClick={clearPanicPlan}
          className="w-full py-3 rounded-2xl text-xs dark:text-red-400/70 text-red-500/70 dark:border dark:border-red-500/15 border border-red-200/50 hover:dark:text-red-400 hover:text-red-600 hover:dark:border-red-500/30 transition-all flex items-center justify-center gap-2">
          <Trash2 size={12} />Remove Plan &amp; Start Over
        </button>
      </div>
    </div>
  );
}

// ─── Timetable Wizard ─────────────────────────────────────────────────────────

function StepDots({ step, total }: { step: number; total: number }) {
  return (
    <div className="flex items-center gap-2">
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} className={`rounded-full transition-all duration-300 ${
          i < step
            ? "w-2 h-2 dark:bg-cyan-400 bg-blue-500"
            : i === step
            ? "w-5 h-2 dark:bg-cyan-400 bg-blue-500"
            : "w-2 h-2 dark:bg-white/15 bg-gray-300"
        }`} />
      ))}
    </div>
  );
}

function SubjectCard({
  sub, colorIdx, onRename, onDelete, onAddSubtopic, onDeleteSubtopic,
}: {
  sub: Subject2; colorIdx: number;
  onRename: (name: string) => void;
  onDelete: () => void;
  onAddSubtopic: (name: string) => void;
  onDeleteSubtopic: (id: string) => void;
}) {
  const [stInput, setStInput] = useState("");
  const c = S_COLORS[colorIdx % S_COLORS.length];

  function addSt() {
    const v = stInput.trim();
    if (!v) return;
    onAddSubtopic(v);
    setStInput("");
  }

  return (
    <div className={`rounded-2xl border p-4 ${c.bg} ${c.border}`}>
      <div className="flex items-center gap-2 mb-3">
        <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${c.dot}`} />
        <input
          value={sub.name}
          onChange={e => onRename(e.target.value)}
          placeholder="Subject name…"
          className={`flex-1 bg-transparent border-none outline-none text-sm font-semibold ${c.text} placeholder-current/40`}
        />
        <button onClick={onDelete} className="opacity-40 hover:opacity-80 transition-opacity">
          <X size={13} className="dark:text-white text-gray-700" />
        </button>
      </div>

      {/* Subtopics */}
      <div className="space-y-1.5 mb-3">
        {sub.subtopics.map(st => (
          <div key={st.id} className="flex items-center gap-2 group">
            <div className="w-1.5 h-1.5 rounded-full dark:bg-white/20 bg-gray-400 flex-shrink-0" />
            <span className="flex-1 text-xs dark:text-gray-300 text-gray-600">{st.name}</span>
            <button
              onClick={() => onDeleteSubtopic(st.id)}
              className="opacity-0 group-hover:opacity-60 hover:!opacity-100 transition-opacity"
            ><X size={10} className="dark:text-white text-gray-600" /></button>
          </div>
        ))}
      </div>

      {/* Add subtopic input */}
      <div className="flex gap-1.5">
        <input
          value={stInput}
          onChange={e => setStInput(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addSt(); } }}
          placeholder="Add subtopic…"
          className="flex-1 bg-transparent border dark:border-white/10 border-gray-200 rounded-lg px-2.5 py-1.5 text-xs dark:text-white text-gray-800 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none dark:focus:border-white/25 focus:border-gray-400 transition-colors"
        />
        <button
          onClick={addSt}
          className="px-2.5 py-1.5 rounded-lg dark:bg-white/8 bg-white border dark:border-white/12 border-gray-200 dark:text-gray-300 text-gray-600 hover:dark:bg-white/14 hover:bg-gray-50 transition-colors"
        ><Plus size={11} /></button>
      </div>
    </div>
  );
}

function TimetablePage() {
  const STORE_KEY = "nl_tt_days_v2";
  const DONE_KEY  = "nl_tt_done_v2";
  const META_KEY  = "nl_tt_meta_v2";

  function loadDays(): ScheduledDay[] {
    try { const s = localStorage.getItem(STORE_KEY); return s ? JSON.parse(s) : []; } catch { return []; }
  }
  function loadDoneSet(): Set<string> {
    try { const s = localStorage.getItem(DONE_KEY); return s ? new Set<string>(JSON.parse(s)) : new Set(); } catch { return new Set(); }
  }
  function loadMeta(): { examDate: string; maxHoursPerDay: number } | null {
    try { const s = localStorage.getItem(META_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
  }

  const [step, setStep]   = useState<0 | 1>(() => loadDays().length > 0 ? 1 : 0);
  const [days, setDays]   = useState<ScheduledDay[]>(loadDays);
  const [done, setDone]   = useState<Set<string>>(loadDoneSet);
  const [meta, setMeta]   = useState<{ examDate: string; maxHoursPerDay: number } | null>(loadMeta);

  const [subjects, setSubjects] = useState<Subject2[]>([
    { id: genId(), name: "Mathematics", subtopics: [{ id: genId(), name: "Calculus" }, { id: genId(), name: "Linear Algebra" }], colorIdx: 0 },
    { id: genId(), name: "Physics", subtopics: [{ id: genId(), name: "Mechanics" }, { id: genId(), name: "Electrostatics" }], colorIdx: 1 },
  ]);
  const [maxHours,  setMaxHours]  = useState(6);
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [examDate,  setExamDate]  = useState(() => {
    const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10);
  });

  const [revisions,  setRevisions]  = useState<RevisionEntry[]>([]);
  const [revSubject, setRevSubject] = useState("");
  const [revDays,    setRevDays]    = useState(7);
  const [expanded,   setExpanded]   = useState<Set<number>>(new Set());

  function toggleDone(key: string) {
    setDone(prev => {
      const n = new Set(prev);
      n.has(key) ? n.delete(key) : n.add(key);
      localStorage.setItem(DONE_KEY, JSON.stringify([...n]));
      return n;
    });
  }

  function toggleExpand(dayNum: number) {
    setExpanded(prev => { const n = new Set(prev); n.has(dayNum) ? n.delete(dayNum) : n.add(dayNum); return n; });
  }

  function addSubject() { setSubjects(prev => [...prev, { id: genId(), name: "", subtopics: [], colorIdx: prev.length % S_COLORS.length }]); }
  function updateSubject(id: string, patch: Partial<Subject2>) { setSubjects(prev => prev.map(s => s.id === id ? { ...s, ...patch } : s)); }
  function deleteSubject(id: string) { setSubjects(prev => prev.filter(s => s.id !== id)); }
  function addSubtopic(sId: string, name: string) { setSubjects(prev => prev.map(s => s.id === sId ? { ...s, subtopics: [...s.subtopics, { id: genId(), name }] } : s)); }
  function deleteSubtopic(sId: string, stId: string) { setSubjects(prev => prev.map(s => s.id === sId ? { ...s, subtopics: s.subtopics.filter(st => st.id !== stId) } : s)); }

  function canGenerate() {
    return subjects.length > 0 && subjects.some(s => s.name.trim() && s.subtopics.length > 0) && startDate < examDate;
  }

  function handleGenerate() {
    const validSubs  = subjects.filter(s => s.name.trim() && s.subtopics.length > 0);
    const totalHrs   = parseFloat((daysBetween(startDate, examDate) * maxHours).toFixed(1));
    const allocated  = initialAllocate(validSubs, totalHrs);
    const scheduled  = generateDayByDaySchedule(allocated, startDate, examDate, maxHours);
    const m          = { examDate, maxHoursPerDay: maxHours };
    setDays(scheduled);
    setMeta(m);
    setDone(new Set());
    setExpanded(new Set());
    localStorage.setItem(STORE_KEY, JSON.stringify(scheduled));
    localStorage.setItem(META_KEY,  JSON.stringify(m));
    localStorage.removeItem(DONE_KEY);
    setStep(1);
  }

  function clearPlan() {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(DONE_KEY);
    localStorage.removeItem(META_KEY);
    setDays([]); setDone(new Set()); setMeta(null); setExpanded(new Set()); setStep(0);
  }

  function addRevision() {
    if (!revSubject.trim()) return;
    setRevisions(prev => [...prev, { id: genId(), subject: revSubject.trim(), daysLeft: revDays }]);
    setRevSubject(""); setRevDays(7);
  }

  const completedCount = days.filter(d => done.has(`day_${d.dayNum}`)).length;
  const todayStr       = new Date().toISOString().slice(0, 10);
  const todayDay       = days.find(d => d.date === todayStr);
  const daysRemaining  = meta ? Math.max(0, daysBetween(todayStr, meta.examDate) - 1) : 0;

  return (
    <div className="pt-16 min-h-screen dark:bg-[#050508] bg-[#f8faff]">
      <div className="max-w-4xl mx-auto px-4 py-10">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <div className="w-8 h-8 rounded-xl dark:bg-cyan-400/15 bg-blue-100 flex items-center justify-center">
                <Calendar size={15} className="dark:text-cyan-400 text-blue-600" />
              </div>
              <h1 className="font-orbitron text-lg dark:text-white text-gray-900 tracking-wide">STUDY PLANNER</h1>
            </div>
            <p className="text-xs dark:text-gray-500 text-gray-400 ml-11">
              {step === 0 ? "Define your subjects and exam window" : `Day-by-day plan · ${completedCount}/${days.length} days complete · Saved automatically`}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {step === 1 && (
              <button onClick={clearPlan} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs dark:bg-red-500/10 dark:border dark:border-red-500/20 dark:text-red-400 bg-red-50 border border-red-200 text-red-600 hover:dark:bg-red-500/18 hover:bg-red-100 transition-all">
                <Trash2 size={11} />Remove Plan
              </button>
            )}
            <StepDots step={step} total={2} />
          </div>
        </div>

        {/* ── STEP 0: Setup ── */}
        {step === 0 && (
          <div className="space-y-6">
            <div>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold dark:text-white text-gray-900">Your Subjects</h2>
                <button onClick={addSubject} className="flex items-center gap-1.5 text-xs dark:text-cyan-400 text-blue-600 hover:opacity-80 transition-opacity">
                  <Plus size={13} />Add Subject
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {subjects.map(sub => (
                  <SubjectCard key={sub.id} sub={sub} colorIdx={sub.colorIdx}
                    onRename={name => updateSubject(sub.id, { name })}
                    onDelete={() => deleteSubject(sub.id)}
                    onAddSubtopic={name => addSubtopic(sub.id, name)}
                    onDeleteSubtopic={stId => deleteSubtopic(sub.id, stId)}
                  />
                ))}
                {subjects.length === 0 && (
                  <button onClick={addSubject} className="col-span-2 rounded-2xl border-2 border-dashed dark:border-white/10 border-gray-200 py-10 text-center dark:text-gray-600 text-gray-400 text-sm hover:dark:border-cyan-400/30 hover:dark:text-cyan-400 transition-all">
                    <Plus size={20} className="mx-auto mb-2" />Add your first subject
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="card p-4">
                <label className="text-xs dark:text-gray-400 text-gray-500 font-medium mb-3 block">
                  Max Hours / Day <span className="font-orbitron font-bold dark:text-cyan-400 text-blue-600 ml-1">{maxHours}h</span>
                </label>
                <input type="range" min={1} max={12} step={0.5} value={maxHours} onChange={e => setMaxHours(Number(e.target.value))}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer" style={{ accentColor: "#00e5ff" }} />
                <div className="flex justify-between text-[10px] dark:text-gray-600 text-gray-400 mt-1.5"><span>1h</span><span>6h</span><span>12h</span></div>
              </div>
              <div className="card p-4">
                <label className="text-xs dark:text-gray-400 text-gray-500 font-medium mb-2 block">Start Date</label>
                <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
                  className="w-full dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2 text-xs dark:text-white text-gray-800 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all dark:[color-scheme:dark]" />
              </div>
              <div className="card p-4">
                <label className="text-xs dark:text-gray-400 text-gray-500 font-medium mb-2 block">Exam Date</label>
                <input type="date" value={examDate} min={startDate} onChange={e => setExamDate(e.target.value)}
                  className="w-full dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2 text-xs dark:text-white text-gray-800 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all dark:[color-scheme:dark]" />
              </div>
            </div>

            {startDate && examDate && startDate < examDate && (
              <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl dark:bg-cyan-400/8 dark:border dark:border-cyan-400/15 bg-blue-50 border border-blue-100">
                <Calendar size={12} className="dark:text-cyan-400 text-blue-600 flex-shrink-0" />
                <span className="text-xs dark:text-gray-400 text-gray-500">
                  <span className="dark:text-cyan-300 text-blue-700 font-medium">{daysBetween(startDate, examDate)} days</span> · <span className="dark:text-cyan-300 text-blue-700 font-medium">{maxHours}h/day</span> · AI generates specific daily goals
                </span>
              </div>
            )}

            <button onClick={handleGenerate} disabled={!canGenerate()}
              className="w-full py-4 rounded-2xl font-semibold text-sm transition-all flex items-center justify-center gap-2.5 cyber-glow dark:bg-gradient-to-r dark:from-cyan-500/20 dark:to-blue-600/20 dark:border dark:border-cyan-400/30 dark:text-cyan-400 dark:hover:from-cyan-500/28 bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-35 disabled:cursor-not-allowed">
              <Sparkles size={15} />Generate Day-by-Day Timetable
            </button>
          </div>
        )}

        {/* ── STEP 1: Day-by-Day Schedule ── */}
        {step === 1 && days.length > 0 && (
          <div className="space-y-6">

            {/* Summary stats */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { l: "Total Days",  v: days.length.toString(),                    c: "cyan"   },
                { l: "Completed",   v: completedCount.toString(),                  c: "green"  },
                { l: "Remaining",   v: (days.length - completedCount).toString(),  c: "red"    },
                { l: "Exam In",     v: `${daysRemaining}d`,                        c: "yellow" },
              ].map(s => (
                <div key={s.l} className="card p-3.5 text-center">
                  <p className={`font-orbitron font-bold text-xl mb-0.5 ${
                    s.c === "cyan" ? "dark:text-cyan-400 text-blue-600" :
                    s.c === "green" ? "dark:text-green-400 text-green-600" :
                    s.c === "red" ? "dark:text-red-400 text-red-500" :
                    "dark:text-yellow-400 text-yellow-600"
                  }`}>{s.v}</p>
                  <p className="text-[10px] dark:text-gray-500 text-gray-400 uppercase tracking-wider">{s.l}</p>
                </div>
              ))}
            </div>

            {/* Overall progress */}
            <div className="card p-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs dark:text-gray-400 text-gray-500 font-medium">Overall Progress</span>
                <span className="font-orbitron text-xs font-bold dark:text-cyan-400 text-blue-600">{Math.round((completedCount / Math.max(1, days.length)) * 100)}%</span>
              </div>
              <div className="h-2 rounded-full dark:bg-white/6 bg-gray-200 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${(completedCount / Math.max(1, days.length)) * 100}%`, background: "linear-gradient(90deg,#00e5ff,#3b82f6)" }} />
              </div>
            </div>

            {/* Today's focus — highlighted */}
            {todayDay && (
              <div className={`rounded-2xl p-5 border-2 transition-all ${done.has(`day_${todayDay.dayNum}`) ? "dark:border-green-500/35 border-green-300 dark:bg-green-500/6 bg-green-50" : "dark:border-cyan-400/40 border-blue-300 dark:bg-cyan-400/6 bg-blue-50 cyber-glow"}`}>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <p className="text-xs font-orbitron font-bold dark:text-cyan-400 text-blue-600 tracking-widest">TODAY — DAY {todayDay.dayNum}</p>
                    <p className="text-[10px] dark:text-gray-400 text-gray-500 mt-0.5">{todayDay.date} · {fmtH(todayDay.totalHours)} of focused study</p>
                  </div>
                  <button onClick={() => toggleDone(`day_${todayDay.dayNum}`)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                      done.has(`day_${todayDay.dayNum}`)
                        ? "dark:bg-green-500/20 dark:text-green-400 dark:border dark:border-green-500/35 bg-green-100 text-green-700 border border-green-300"
                        : "dark:bg-cyan-400/15 dark:text-cyan-400 dark:border dark:border-cyan-400/30 bg-blue-100 text-blue-700 border border-blue-200 hover:dark:bg-cyan-400/25 hover:bg-blue-200"
                    }`}>
                    {done.has(`day_${todayDay.dayNum}`) ? <><CheckCircle2 size={12} />Done!</> : <><Target size={12} />Mark Complete</>}
                  </button>
                </div>
                <div className="space-y-2">
                  {todayDay.tasks.map((task, ti) => {
                    const c = S_COLORS[task.colorIdx % S_COLORS.length];
                    return (
                      <div key={ti} className={`flex items-center justify-between p-3 rounded-xl border ${c.bg} ${c.border}`}>
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-2 h-2 rounded-full flex-shrink-0 ${c.dot}`} />
                          <span className={`text-xs font-semibold flex-shrink-0 ${c.text}`}>{task.subjectName}</span>
                          <span className="text-xs dark:text-gray-400 text-gray-500 flex-shrink-0">›</span>
                          <span className="text-xs dark:text-gray-300 text-gray-600 truncate">{task.subtopicName}</span>
                        </div>
                        <span className={`font-orbitron text-xs font-bold flex-shrink-0 ml-2 ${c.text}`}>{fmtH(task.hours)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* All days */}
            <div>
              <h2 className="text-sm font-semibold dark:text-white text-gray-900 mb-3 flex items-center gap-2">
                <Calendar size={14} className="dark:text-cyan-400 text-blue-600" />Full Schedule
                <span className="text-xs dark:text-gray-500 text-gray-400 font-normal ml-1">— tap a day to expand / mark complete</span>
              </h2>
              <div className="space-y-2">
                {days.map(day => {
                  const isDone    = done.has(`day_${day.dayNum}`);
                  const isToday   = day.date === todayStr;
                  const isOpen    = expanded.has(day.dayNum);
                  const isPast    = day.date < todayStr && !isDone;
                  return (
                    <div key={day.dayNum} className={`rounded-2xl border transition-all overflow-hidden ${
                      isDone   ? "dark:border-green-500/22 dark:bg-green-500/4 border-green-200 bg-green-50/40" :
                      isToday  ? "dark:border-cyan-400/30 dark:bg-cyan-400/5 border-blue-200 bg-blue-50/40" :
                      isPast   ? "dark:border-red-500/18 dark:bg-red-500/4 border-red-100 bg-red-50/30" :
                      "dark:border-white/7 border-gray-100 dark:bg-white/2 bg-white"
                    }`}>
                      {/* Day header — click to expand */}
                      <button onClick={() => toggleExpand(day.dayNum)} className="w-full flex items-center gap-3 p-4 text-left">
                        <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 transition-all ${
                          isDone  ? "dark:bg-green-500/22 bg-green-100" :
                          isToday ? "dark:bg-cyan-400/20 bg-blue-100" :
                          isPast  ? "dark:bg-red-500/15 bg-red-50" :
                          "dark:bg-white/6 bg-gray-100"
                        }`}>
                          {isDone
                            ? <CheckCircle2 size={15} className="dark:text-green-400 text-green-600" />
                            : isPast
                              ? <AlertCircle size={14} className="dark:text-red-400 text-red-500" />
                              : <span className="font-orbitron text-[11px] font-bold dark:text-gray-300 text-gray-600">{day.dayNum}</span>
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className={`text-xs font-bold font-orbitron ${
                              isToday ? "dark:text-cyan-400 text-blue-600" :
                              isDone  ? "dark:text-green-400 text-green-600" :
                              isPast  ? "dark:text-red-400 text-red-500" :
                              "dark:text-white text-gray-900"
                            }`}>
                              DAY {day.dayNum}
                              {isToday ? " · TODAY" : isDone ? " · DONE" : isPast ? " · MISSED" : ""}
                            </p>
                            <p className="text-[10px] dark:text-gray-500 text-gray-400">{day.date}</p>
                          </div>
                          <p className="text-[10px] dark:text-gray-500 text-gray-400 mt-0.5 truncate">
                            {day.tasks.map(t => t.subtopicName).join(" · ")}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 flex-shrink-0">
                          <span className="font-orbitron text-[10px] font-bold dark:text-gray-500 text-gray-400">{fmtH(day.totalHours)}</span>
                          <ChevronDown size={12} className={`dark:text-gray-600 text-gray-400 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                        </div>
                      </button>

                      {/* Expanded tasks */}
                      {isOpen && (
                        <div className="px-4 pb-4 space-y-1.5 border-t dark:border-white/5 border-gray-100 pt-3">
                          {day.tasks.map((task, ti) => {
                            const c = S_COLORS[task.colorIdx % S_COLORS.length];
                            return (
                              <div key={ti} className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs ${isDone ? "opacity-50" : ""} ${c.bg} ${c.border}`}>
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${c.dot}`} />
                                  <span className={`font-semibold flex-shrink-0 ${c.text}`}>{task.subjectName}</span>
                                  <span className="dark:text-gray-400 text-gray-500 truncate">— {task.subtopicName}</span>
                                </div>
                                <span className={`font-orbitron font-bold flex-shrink-0 ml-2 ${c.text}`}>{fmtH(task.hours)}</span>
                              </div>
                            );
                          })}
                          <button onClick={() => toggleDone(`day_${day.dayNum}`)}
                            className={`w-full mt-1 py-2 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                              isDone
                                ? "dark:bg-green-500/12 dark:border dark:border-green-500/22 dark:text-green-400 bg-green-50 border border-green-200 text-green-600"
                                : "dark:bg-white/5 dark:border dark:border-white/10 dark:text-gray-300 bg-gray-50 border border-gray-200 text-gray-700 hover:dark:bg-cyan-400/10 hover:dark:border-cyan-400/20 hover:dark:text-cyan-400 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-600"
                            }`}>
                            {isDone ? <><X size={11} />Unmark</> : <><CheckCircle2 size={11} />Mark Day Complete</>}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Revision Urgency Tracker */}
            <div>
              <div className="flex items-center gap-2 mb-4">
                <Zap size={15} className="dark:text-red-400 text-red-500" />
                <h2 className="text-sm font-semibold dark:text-white text-gray-900">Revision Urgency Tracker</h2>
              </div>
              <div className="card p-4 mb-4">
                <p className="text-xs dark:text-gray-400 text-gray-500 mb-3">Add a subject to get a revision intensity recommendation.</p>
                <div className="flex gap-2 mb-3">
                  <input value={revSubject} onChange={e => setRevSubject(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addRevision(); }}
                    placeholder="Subject name…"
                    className="flex-1 dark:bg-white/5 bg-gray-50 dark:border dark:border-white/10 border border-gray-200 rounded-xl px-3 py-2 text-xs dark:text-white text-gray-800 dark:placeholder-gray-600 placeholder-gray-400 focus:outline-none dark:focus:border-cyan-400/35 focus:border-blue-400 transition-all" />
                </div>
                <div className="flex items-center gap-3 mb-3">
                  <label className="text-xs dark:text-gray-400 text-gray-500 whitespace-nowrap">Days left: <span className="font-orbitron font-bold dark:text-white text-gray-900">{revDays}</span></label>
                  <input type="range" min={1} max={60} step={1} value={revDays} onChange={e => setRevDays(Number(e.target.value))}
                    className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer" style={{ accentColor: "#ff1744" }} />
                </div>
                <button onClick={addRevision} disabled={!revSubject.trim()}
                  className="w-full py-2.5 rounded-xl text-xs font-medium dark:bg-red-500/12 dark:border dark:border-red-500/22 dark:text-red-400 bg-red-50 border border-red-200 text-red-600 hover:dark:bg-red-500/20 hover:bg-red-100 transition-all disabled:opacity-40 flex items-center justify-center gap-1.5">
                  <Plus size={12} />Add Revision Entry
                </button>
              </div>
              {revisions.length === 0 && <div className="text-center py-6 text-xs dark:text-gray-600 text-gray-400">No revision entries yet.</div>}
              <div className="space-y-3">
                {revisions.map(rev => {
                  const r = revisionRec(rev.daysLeft);
                  return (
                    <div key={rev.id} className={`rounded-2xl border p-4 ${r.cls}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="text-sm font-semibold dark:text-white text-gray-900 truncate">{rev.subject}</span>
                            <span className="text-[10px] font-orbitron font-bold px-2 py-0.5 rounded-full" style={{ color: r.bar, background: r.bar + "22", border: `1px solid ${r.bar}44` }}>{r.label}</span>
                          </div>
                          <p className="text-xs dark:text-gray-400 text-gray-500 mb-2">{r.intensity}</p>
                          <div className="flex items-center gap-3">
                            <div className="h-1.5 flex-1 rounded-full dark:bg-white/6 bg-gray-100 overflow-hidden">
                              <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(5, Math.min(100, 100 - (rev.daysLeft / 60) * 100))}%`, background: r.bar }} />
                            </div>
                            <span className="text-xs font-orbitron font-bold flex-shrink-0 dark:text-white text-gray-800">{rev.daysLeft}d left</span>
                          </div>
                          <p className="text-xs dark:text-gray-500 text-gray-400 mt-1.5">Recommended: <span className="dark:text-white text-gray-800 font-medium">{r.hoursDay}</span></p>
                        </div>
                        <button onClick={() => setRevisions(prev => prev.filter(x => x.id !== rev.id))} className="opacity-40 hover:opacity-80 transition-opacity flex-shrink-0">
                          <X size={13} className="dark:text-white text-gray-700" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button onClick={clearPlan}
              className="w-full py-2.5 text-xs dark:text-gray-600 text-gray-400 hover:dark:text-red-400 hover:text-red-500 transition-colors flex items-center justify-center gap-1.5">
              <Trash2 size={11} />Remove Plan & Start Over
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>("landing");
  const [dark, setDark] = useState(true);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: "'Inter', sans-serif" }}>
      <style>{G}</style>
      <Navbar page={page} setPage={setPage} dark={dark} setDark={setDark} />
      {page === "landing" && <LandingPage setPage={setPage} />}
      {page === "dashboard" && <StudentDashboard setPage={setPage} />}
      {page === "tutor" && <AITutor />}
      {page === "quiz" && <AdaptiveQuiz setPage={setPage} />}
      {page === "exam" && <ExamVault />}
      {page === "certificate" && <CertificatePage />}
      {page === "admin" && <AdminDashboard setPage={setPage} />}
      {page === "timetable" && <TimetablePage />}
      {page === "pomodoro" && <PomodoroPage />}
      {page === "panic" && <PanicModePage setPage={setPage} />}
    </div>
  );
}
