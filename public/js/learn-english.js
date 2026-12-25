document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const menuButton = document.getElementById("menuButton");
  const mobileMenu = document.getElementById("mobileMenu");

  function renderIcons() {
    window.lucide?.createIcons();
  }

  function setMenu(open) {
    if (!menuButton || !mobileMenu) return;

    mobileMenu.classList.toggle("hidden", !open);

    menuButton.setAttribute("aria-expanded", String(open));

    menuButton.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");

    menuButton.innerHTML = `
      <i
        data-lucide="${open ? "x" : "menu"}"
        class="h-6 w-6"
        aria-hidden="true"
      ></i>
    `;

    renderIcons();
  }

  menuButton?.addEventListener("click", () => {
    const open = menuButton.getAttribute("aria-expanded") === "true";

    setMenu(!open);
  });

  mobileMenu?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => setMenu(false));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuButton?.getAttribute("aria-expanded") === "true") {
      setMenu(false);
      menuButton.focus();
    }
  });

  renderIcons();
});

/* ==================================================
   ENGLISH ACADEMY - INTERACTIVE GRAMMAR DEMO
================================================== */

document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  const questions = [
    {
      question: "She ___ a student.",
      options: ["am", "is", "are"],
      correct: 1,
      explanation: "We use 'is' with she, he and it. The correct sentence is: She is a student.",
    },
    {
      question: "I have ___ apple.",
      options: ["a", "an", "the"],
      correct: 1,
      explanation: "We use 'an' before a vowel sound. Apple begins with a vowel sound.",
    },
    {
      question: "They ___ football every day.",
      options: ["play", "plays", "playing"],
      correct: 0,
      explanation: "In the simple present tense, we use the base verb 'play' with they.",
    },
    {
      question: "What is the plural of 'child'?",
      options: ["Childs", "Childes", "Children"],
      correct: 2,
      explanation: "'Children' is the irregular plural form of 'child'.",
    },
    {
      question: "Which sentence is correct?",
      options: ["He go to school.", "He goes to school.", "He going to school."],
      correct: 1,
      explanation: "In the simple present tense, we use 'goes' with he, she and it.",
    },
  ];

  /* =========================
     DOM ELEMENTS
  ========================= */

  const elements = {
    content: document.getElementById("englishQuizContent"),
    result: document.getElementById("englishQuizResult"),
    counter: document.getElementById("quizCounter"),
    progress: document.getElementById("quizProgress"),
    progressBar: document.getElementById("quizProgressBar"),
    questionNumber: document.getElementById("quizQuestionNumber"),
    question: document.getElementById("quizQuestion"),
    options: document.getElementById("quizOptions"),
    feedback: document.getElementById("quizFeedback"),
    feedbackTitle: document.getElementById("quizFeedbackTitle"),
    explanation: document.getElementById("quizExplanation"),
    nextButton: document.getElementById("quizNextButton"),
    nextLabel: document.getElementById("quizNextLabel"),
    restartButton: document.getElementById("quizRestartButton"),
    scoreRing: document.getElementById("quizScoreRing"),
    finalScore: document.getElementById("quizFinalScore"),
    percentage: document.getElementById("quizPercentage"),
    resultHeading: document.getElementById("quizResultHeading"),
    resultTitle: document.getElementById("quizResultTitle"),
    resultMessage: document.getElementById("quizResultMessage"),
  };

  if (Object.values(elements).some((element) => !element)) {
    return;
  }

  /* =========================
     QUIZ STATE
  ========================= */

  let currentQuestion = 0;
  let score = 0;
  let answered = false;
  let finished = false;

  const totalQuestions = questions.length;

  const progressClasses = ["w-1/5", "w-2/5", "w-3/5", "w-4/5", "w-full"];

  function renderIcons() {
    window.lucide?.createIcons();
  }

  /* =========================
     RENDER QUESTION
  ========================= */

  function renderQuestion(moveFocus = false) {
    const item = questions[currentQuestion];

    answered = false;

    elements.counter.textContent = `${currentQuestion + 1}/${totalQuestions}`;

    elements.questionNumber.textContent = `Question ${String(currentQuestion + 1).padStart(2, "0")}`;

    elements.question.textContent = item.question;

    elements.progressBar.classList.remove(...progressClasses);

    elements.progressBar.classList.add(progressClasses[currentQuestion]);

    elements.progress.setAttribute("aria-valuenow", String(currentQuestion + 1));

    elements.feedback.classList.add("hidden");

    elements.nextButton.disabled = true;

    elements.nextLabel.textContent =
      currentQuestion === totalQuestions - 1 ? "View My Result" : "Next Question";

    elements.options.replaceChildren();

    item.options.forEach((option, index) => {
      const button = document.createElement("button");

      button.type = "button";

      button.className = `
        flex min-h-14 w-full items-center gap-3
        rounded-xl border border-slate-200
        bg-white p-3 text-left font-semibold
        text-slate-800 transition
        hover:border-indigo-400 hover:bg-indigo-50
        focus-visible:outline-2
        focus-visible:outline-offset-2
        focus-visible:outline-indigo-600
        disabled:cursor-default
      `;

      button.dataset.optionIndex = String(index);

      button.innerHTML = `
        <span class="
          flex h-9 w-9 shrink-0 items-center
          justify-center rounded-lg bg-slate-100
          text-sm font-bold text-slate-600
        ">
          ${String.fromCharCode(65 + index)}
        </span>

        <span class="quiz-option-text flex-1"></span>

        <span
          class="quiz-option-icon shrink-0"
          aria-hidden="true"
        ></span>
      `;

      button.querySelector(".quiz-option-text").textContent = option;

      button.addEventListener("click", () => {
        selectAnswer(index);
      });

      elements.options.appendChild(button);
    });

    renderIcons();

    if (moveFocus) {
      elements.question.focus({
        preventScroll: true,
      });
    }
  }

  /* =========================
     SELECT ANSWER
  ========================= */

  function selectAnswer(selectedIndex) {
    if (answered || finished) return;

    answered = true;

    const item = questions[currentQuestion];

    const isCorrect = selectedIndex === item.correct;

    if (isCorrect) {
      score++;
    }

    const buttons = elements.options.querySelectorAll("button");

    buttons.forEach((button, index) => {
      button.disabled = true;

      const icon = button.querySelector(".quiz-option-icon");

      button.classList.remove("hover:border-indigo-400", "hover:bg-indigo-50");

      if (index === item.correct) {
        button.classList.remove("border-slate-200", "bg-white");

        button.classList.add("border-emerald-500", "bg-emerald-50");

        icon.innerHTML = `
          <i
            data-lucide="check-circle"
            class="h-5 w-5 text-emerald-600"
          ></i>
        `;

        button.setAttribute("aria-label", `${item.options[index]}, correct answer`);
      } else if (index === selectedIndex) {
        button.classList.remove("border-slate-200", "bg-white");

        button.classList.add("border-red-400", "bg-red-50");

        icon.innerHTML = `
          <i
            data-lucide="x-circle"
            class="h-5 w-5 text-red-500"
          ></i>
        `;

        button.setAttribute("aria-label", `${item.options[index]}, incorrect answer`);
      }
    });

    /* RESET FEEDBACK STYLES */

    elements.feedback.classList.remove(
      "hidden",
      "border-emerald-200",
      "bg-emerald-50",
      "border-amber-200",
      "bg-amber-50",
    );

    elements.feedbackTitle.classList.remove("text-emerald-700", "text-amber-700");

    if (isCorrect) {
      elements.feedback.classList.add("border-emerald-200", "bg-emerald-50");

      elements.feedbackTitle.classList.add("text-emerald-700");

      elements.feedbackTitle.textContent = "Correct! Well done.";
    } else {
      elements.feedback.classList.add("border-amber-200", "bg-amber-50");

      elements.feedbackTitle.classList.add("text-amber-700");

      elements.feedbackTitle.textContent = "Good try! Keep learning.";
    }

    elements.explanation.textContent = item.explanation;

    elements.nextButton.disabled = false;

    renderIcons();

    elements.nextButton.focus({
      preventScroll: true,
    });
  }

  /* =========================
     NEXT QUESTION
  ========================= */

  function nextQuestion() {
    if (!answered || finished) return;

    if (currentQuestion < totalQuestions - 1) {
      currentQuestion++;
      renderQuestion(true);
    } else {
      showResult();
    }
  }

  /* =========================
     SHOW RESULT
  ========================= */

  function showResult() {
    finished = true;

    const percentage = Math.round((score / totalQuestions) * 100);

    elements.content.classList.add("hidden");
    elements.result.classList.remove("hidden");

    elements.finalScore.textContent = `${score}/${totalQuestions}`;

    elements.percentage.textContent = `${percentage}% Correct`;

    const circumference = 2 * Math.PI * 50;

    const offset = circumference - (percentage / 100) * circumference;

    elements.scoreRing.setAttribute("stroke-dashoffset", String(offset));

    if (percentage === 100) {
      elements.resultTitle.textContent = "Excellent Work!";

      elements.resultMessage.textContent =
        "You answered every question correctly. Keep practising and continue developing your English skills.";
    } else if (percentage >= 60) {
      elements.resultTitle.textContent = "Great Progress!";

      elements.resultMessage.textContent =
        "You are building your grammar skills. Regular practice will help you become more confident.";
    } else {
      elements.resultTitle.textContent = "Every Step Counts!";

      elements.resultMessage.textContent =
        "Learning takes practice. Start with basic grammar and improve one step at a time.";
    }

    elements.resultHeading.focus({
      preventScroll: true,
    });

    renderIcons();
  }

  /* =========================
     RESTART QUIZ
  ========================= */

  function restartQuiz() {
    currentQuestion = 0;
    score = 0;
    answered = false;
    finished = false;

    elements.scoreRing.setAttribute("stroke-dashoffset", String(2 * Math.PI * 50));

    elements.result.classList.add("hidden");
    elements.content.classList.remove("hidden");

    renderQuestion(true);
  }

  /* =========================
     EVENT LISTENERS
  ========================= */

  elements.nextButton.addEventListener("click", nextQuestion);

  elements.restartButton.addEventListener("click", restartQuiz);

  /* =========================
     INITIALIZE
  ========================= */

  renderQuestion();

  console.log("English grammar demo initialized successfully.");
});
