import os
import socket
import subprocess
from datetime import datetime, timedelta
from uuid import uuid4

from flask import Flask, jsonify, redirect, render_template, request, send_from_directory, url_for
from flask_cors import CORS

FRONTEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "../frontend"))
FRONTEND_DIST = os.path.join(FRONTEND_ROOT, "dist")
BACKEND_TEMPLATES = os.path.join(os.path.dirname(__file__), "templates")

app = Flask(
    __name__,
    static_folder=FRONTEND_DIST,
    static_url_path="",
    template_folder=BACKEND_TEMPLATES,
)
CORS(app)
app.config["SECRET_KEY"] = "hackathon-demo-secret"

STATE = {
    "subjects": [],
    "timetable": [],
    "progress": [],
    "quizzes": {},
    "teacher_tests": [],
    "certificate": None,
}


def ensure_frontend_built():
    index_path = os.path.join(FRONTEND_DIST, "index.html")
    if os.path.exists(index_path):
        return

    if not os.path.exists(FRONTEND_ROOT):
        raise RuntimeError(
            "Frontend folder not found. Make sure study-planner/frontend exists."
        )

    node_modules_path = os.path.join(FRONTEND_ROOT, "node_modules")
    if not os.path.exists(node_modules_path):
        print("Installing frontend dependencies...")
        subprocess.run(["npm", "install"], cwd=FRONTEND_ROOT, check=True)

    print("Building frontend for Flask static serving...")
    subprocess.run(["npm", "run", "build"], cwd=FRONTEND_ROOT, check=True)

    if not os.path.exists(index_path):
        raise RuntimeError("Frontend build failed: dist/index.html not found.")


def get_local_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def parse_date(value):
    return datetime.strptime(value, "%Y-%m-%d").date()


@app.route("/generate_timetable", methods=["POST"])
def generate_timetable():
    payload = request.get_json() or {}
    subjects = payload.get(
        "subjects",
        [
            {
                "name": "General Study",
                "topics": ["Core review", "Practice tests", "Flashcards"],
            }
        ],
    )
    start_date = parse_date(
        payload.get("start_date", payload.get("startDate", datetime.now().strftime("%Y-%m-%d")))
    )
    exam_date = parse_date(
        payload.get("exam_date", payload.get("examDate", (datetime.now() + timedelta(days=14)).strftime("%Y-%m-%d")))
    )
    max_hours = payload.get("max_hours", payload.get("maxHours", 2))
    timetable = make_schedule(subjects, start_date, exam_date, max_hours)
    return jsonify({"timetable": timetable})


def make_schedule(subjects, start_date, exam_date, max_hours):
    study_days = []
    day = start_date
    while day < exam_date:
        study_days.append(day)
        day += timedelta(days=1)

    if not study_days:
        return []

    revision_days = min(3, max(1, len(study_days) // 5))
    learning_days = study_days[:-revision_days] or study_days
    revision_block = study_days[-revision_days:] if len(study_days) > 1 else []

    topics = []
    for subject in subjects:
        for topic in subject["topics"]:
            topics.append({"subject": subject["name"], "topic": topic})

    if not topics:
        return []

    slots = []
    hour_chunks = max(1, min(4, int(max_hours)))
    topic_index = 0

    for day in learning_days:
        for chunk in range(hour_chunks):
            topic = topics[topic_index % len(topics)]
            start_hour = 9 + chunk * 2
            slots.append(
                {
                    "id": str(uuid4()),
                    "date": day.isoformat(),
                    "time": f"{start_hour:02d}:00",
                    "duration": 60,
                    "type": "Learning",
                    "subject": topic["subject"],
                    "topic": topic["topic"],
                    "done": False,
                }
            )
            topic_index += 1

    for day in revision_block:
        for subject in subjects:
            slots.append(
                {
                    "id": str(uuid4()),
                    "date": day.isoformat(),
                    "time": "10:00",
                    "duration": 75,
                    "type": "Revision",
                    "subject": subject["name"],
                    "topic": "Rapid revision + weak areas",
                    "done": False,
                }
            )

    return slots


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def index(path):
    if path and app.static_folder and os.path.exists(os.path.join(app.static_folder, path)):
        return send_from_directory(app.static_folder, path)

    index_path = os.path.join(app.static_folder or "", "index.html")
    if app.static_folder and os.path.exists(index_path):
        return send_from_directory(app.static_folder, "index.html")

    return render_template("index.html")


@app.route("/api/subjects", methods=["GET", "POST"])
def subjects():
    if request.method == "POST":
        payload = request.get_json()
        STATE["subjects"] = payload.get("subjects", [])
        return jsonify({"ok": True, "subjects": STATE["subjects"]})
    return jsonify(STATE["subjects"])


@app.route("/api/timetable", methods=["GET", "POST", "PATCH"])
def timetable():
    if request.method == "POST":
        payload = request.get_json()
        STATE["timetable"] = make_schedule(
            payload.get("subjects", []),
            parse_date(payload["startDate"]),
            parse_date(payload["examDate"]),
            payload.get("maxHours", 2),
        )
        return jsonify(STATE["timetable"])

    if request.method == "PATCH":
        payload = request.get_json()
        for slot in STATE["timetable"]:
            if slot["id"] == payload["id"]:
                slot.update({key: payload[key] for key in payload if key in slot})
                if payload.get("done"):
                    STATE["progress"].append(
                        {
                            "subject": slot["subject"],
                            "topic": slot["topic"],
                            "completedAt": datetime.now().strftime("%d %b %Y, %I:%M %p"),
                        }
                    )
                break
        return jsonify({"ok": True, "timetable": STATE["timetable"], "progress": STATE["progress"]})

    return jsonify(STATE["timetable"])


@app.route("/api/quiz", methods=["POST"])
def quiz():
    payload = request.get_json()
    topic = payload.get("topic", "General Topic")
    questions = [
        {
            "id": "q1",
            "question": f"What is the main idea of {topic}?",
            "options": ["Core concept", "Random fact", "Unrelated formula", "Skipped topic"],
            "answer": "Core concept",
            "explanation": f"Start by defining {topic}, then connect it to one example from your notes.",
        },
        {
            "id": "q2",
            "question": f"Best way to revise {topic} before an exam?",
            "options": ["Practice recall", "Only reread", "Avoid examples", "Start after exam"],
            "answer": "Practice recall",
            "explanation": "Active recall reveals weak areas faster than passive rereading.",
        },
        {
            "id": "q3",
            "question": "Which habit improves long-term retention?",
            "options": ["Spaced revision", "All-nighter", "No breaks", "Multitasking"],
            "answer": "Spaced revision",
            "explanation": "Spacing sessions across days helps memory consolidate.",
        },
    ]
    STATE["quizzes"][topic] = questions
    return jsonify(questions)


@app.route("/api/quiz/submit", methods=["POST"])
def submit_quiz():
    payload = request.get_json()
    topic = payload["topic"]
    answers = payload["answers"]
    questions = STATE["quizzes"].get(topic, [])
    result = []
    for question in questions:
        chosen = answers.get(question["id"], "")
        result.append(
            {
                **question,
                "chosen": chosen,
                "correct": chosen == question["answer"],
            }
        )
    return jsonify(result)


@app.route("/api/tests", methods=["GET", "POST"])
def tests():
    if request.method == "POST":
        payload = request.get_json()
        STATE["teacher_tests"].append(
            {
                "id": str(uuid4()),
                "title": payload["title"],
                "opensAt": payload["opensAt"],
                "code": payload["code"],
                "questions": payload.get("questions", "Answer the uploaded teacher questions."),
            }
        )
        return jsonify({"ok": True, "tests": STATE["teacher_tests"]})
    return jsonify(STATE["teacher_tests"])


@app.route("/api/certificate", methods=["POST"])
def certificate():
    payload = request.get_json()
    STATE["certificate"] = {
        "student": payload.get("student", "Student"),
        "course": payload.get("course", "Study Plan"),
        "issued": datetime.now().strftime("%d %B %Y"),
        "stellarTx": "STELLAR-DEMO-" + uuid4().hex[:12].upper(),
    }
    return jsonify(STATE["certificate"])


@app.route("/exam/<test_id>")
def exam(test_id):
    test = next((item for item in STATE["teacher_tests"] if item["id"] == test_id), None)
    if not test:
        return redirect(url_for("index"))
    return render_template("exam.html", test=test)


if __name__ == "__main__":
    ensure_frontend_built()
    local_ip = get_local_ip()
    print("Server available on:")
    print(f"  http://127.0.0.1:5000/")
    print(f"  http://{local_ip}:5000/  (use this from other devices on the same network)")
    print("If teammates cannot connect, check firewall settings and ensure all devices are on the same LAN.")
    app.run(host="0.0.0.0", port=5000, debug=True)

    from flask import Flask, request, jsonify
from flask_cors import CORS
from datetime import datetime

app = Flask(__name__)
CORS(app)

# Simulated user data
user_data = {
    "completed_courses": 0,
    "streak": 0,
    "badges": []
}

@app.route("/complete_course", methods=["POST"])
def complete_course():
    # Update streak and badges
    user_data["completed_courses"] += 1
    user_data["streak"] += 1

    # Award badges based on streak
    if user_data["streak"] == 1:
        user_data["badges"].append("🔥 Beginner Streak")
    elif user_data["streak"] == 5:
        user_data["badges"].append("⚡ Consistency Master")
    elif user_data["streak"] == 10:
        user_data["badges"].append("🏆 Ultimate Learner")

    return jsonify({
        "message": "Course completed!",
        "streak": user_data["streak"],
        "badges": user_data["badges"]
    })
