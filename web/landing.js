"use strict";

(function () {
  var root = document.documentElement;

  /* ==================== THEME TOGGLE (synced with boot.js) ==================== */
  var themeBtn = document.getElementById("lpThemeBtn");
  function setTheme(next) {
    root.dataset.theme = next;
    root.dataset.themePref = next;
    try {
      localStorage.setItem("aaj_theme", JSON.stringify(next));
    } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", next === "dark" ? "#111613" : "#F9F5EC");
  }

  function toggleTheme() {
    var cur = root.dataset.theme === "dark" ? "dark" : "light";
    setTheme(cur === "dark" ? "light" : "dark");
  }

  if (themeBtn) themeBtn.addEventListener("click", toggleTheme);
  document.addEventListener("keydown", function (e) {
    if (e.key !== "t" && e.key !== "T") return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA" || e.metaKey || e.ctrlKey || e.altKey) return;
    toggleTheme();
  });

  /* ==================== MOBILE MENU ==================== */
  var menuBtn = document.getElementById("mobileMenuBtn");
  var mobileDrawer = document.getElementById("mobileDrawer");
  if (menuBtn && mobileDrawer) {
    menuBtn.addEventListener("click", function () {
      var open = mobileDrawer.hasAttribute("hidden");
      if (open) {
        mobileDrawer.removeAttribute("hidden");
        menuBtn.setAttribute("aria-expanded", "true");
      } else {
        mobileDrawer.setAttribute("hidden", "");
        menuBtn.setAttribute("aria-expanded", "false");
      }
    });
    mobileDrawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        mobileDrawer.setAttribute("hidden", "");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  /* ==================== HERO LIVING DIARY SHEET ==================== */
  var HERO_DAYS = {
    gu: {
      lang: "gu",
      date: "Saturday, 19 Dec",
      duration: "0:52",
      title: "બા નો ફોન, ગરમ દૂધ",
      mood: "Mixed",
      win: "અધૂરું કામ પૂરું કર્યું",
      intent: "કાલે વહેલા ઊઠીને ચાલવા જવું છે",
      segments: [
        { text: "આજે સવારે " },
        { text: "બા સાથે ફોન પર વાત થઈ", key: "baa" },
        { text: ". એમણે કહ્યું કે ઠંડીમાં " },
        { text: "ગરમ દૂધ પીને સૂઈ જજે", key: "home" },
        { text: ", અને મને અચાનક " },
        { text: "ઘર બહુ યાદ આવ્યું", key: "family" },
        { text: ". " },
        { text: "ઓફિસમાં કામ ઘણું હતું", key: "work" },
        { text: ", પણ સાંજે મેં મારું અધૂરું કામ પૂરું કર્યું અને થોડી વાર ચાલવા ગયો." }
      ],
      chips: [
        { key: "baa", label: "Baa" },
        { key: "family", label: "Family" },
        { key: "home", label: "Home" },
        { key: "work", label: "Work" }
      ]
    },
    hi: {
      lang: "hi",
      date: "Thursday, 17 Dec",
      duration: "1:04",
      title: "भारी दिन, शाम की चाय",
      mood: "Tired",
      win: "आधे घंटे फोन दूर रखकर आराम किया",
      intent: "कल सुबह सबसे ज़रूरी काम पहले निपटाना है",
      segments: [
        { text: "आज " },
        { text: "सुबह से ही बहुत थकान थी", key: "tired" },
        { text: ", और " },
        { text: "दोपहर में सिरदर्द हो गया", key: "health" },
        { text: "। फिर " },
        { text: "अमन के साथ छत पर चाय पी", key: "aman" },
        { text: " और आधे घंटे फोन दूर रखा, तो थोड़ा हल्का लगा।" }
      ],
      chips: [
        { key: "aman", label: "Aman" },
        { key: "tired", label: "Energy" },
        { key: "health", label: "Rest" }
      ]
    },
    hinglish: {
      lang: "en",
      date: "Monday, 21 Dec",
      duration: "0:48",
      title: "Late deploy, quiet evening call",
      mood: "Relieved",
      win: "Shipped the build before dinner",
      intent: "Start the hard task before checking messages",
      segments: [
        { text: "Aaj ka din kaafi hectic tha, " },
        { text: "teen ghante bug fix mein nikal gaye", key: "work" },
        { text: ". Finally " },
        { text: "release ship ho gaya before dinner", key: "win" },
        { text: ", aur phir " },
        { text: "Mummy se aaram se baat ki", key: "mummy" },
        { text: " without rushing." }
      ],
      chips: [
        { key: "mummy", label: "Mummy" },
        { key: "work", label: "Work" },
        { key: "win", label: "Release" }
      ]
    }
  };

  var heroDayTabs = document.getElementById("heroDayTabs");
  var heroSheetDate = document.getElementById("heroSheetDate");
  var heroVoiceTime = document.getElementById("heroVoiceTime");
  var heroSheetTitle = document.getElementById("heroSheetTitle");
  var heroSheetMood = document.getElementById("heroSheetMood");
  var heroSheetTranscript = document.getElementById("heroSheetTranscript");
  var heroEvidenceChips = document.getElementById("heroEvidenceChips");
  var heroSheetWin = document.getElementById("heroSheetWin");
  var heroSheetIntent = document.getElementById("heroSheetIntent");
  var heroSimBtn = document.getElementById("heroSimBtn");
  var heroSimLabel = document.getElementById("heroSimLabel");
  var heroWave = document.getElementById("heroWave");

  var activeHeroDay = "gu";
  var simTimer = null;

  function stopHeroSim() {
    if (simTimer) {
      clearInterval(simTimer);
      simTimer = null;
    }
    if (heroSimBtn) heroSimBtn.classList.remove("is-playing");
    if (heroWave) heroWave.classList.remove("is-playing");
    if (heroSimLabel) heroSimLabel.textContent = "Simulate voice note";
    if (heroVoiceTime) heroVoiceTime.textContent = HERO_DAYS[activeHeroDay].duration;
  }

  function highlightHeroKey(key) {
    if (!heroSheetTranscript || !heroEvidenceChips) return;
    heroSheetTranscript.querySelectorAll("mark").forEach(function (m) {
      m.classList.toggle("is-lit", m.dataset.q === key);
    });
    heroEvidenceChips.querySelectorAll(".ev-chip").forEach(function (c) {
      c.classList.toggle("is-active", c.dataset.ev === key);
    });
  }

  function renderHeroDay(key) {
    var d = HERO_DAYS[key] || HERO_DAYS.gu;
    activeHeroDay = key;
    stopHeroSim();

    if (heroSheetDate) heroSheetDate.textContent = d.date;
    if (heroVoiceTime) heroVoiceTime.textContent = d.duration;
    if (heroSheetTitle) {
      heroSheetTitle.textContent = d.title;
      heroSheetTitle.setAttribute("lang", d.lang);
    }
    if (heroSheetMood) heroSheetMood.textContent = d.mood;
    if (heroSheetWin) {
      heroSheetWin.textContent = d.win;
      heroSheetWin.setAttribute("lang", d.lang);
    }
    if (heroSheetIntent) {
      heroSheetIntent.textContent = d.intent;
      heroSheetIntent.setAttribute("lang", d.lang);
    }

    if (heroSheetTranscript) {
      heroSheetTranscript.textContent = "";
      heroSheetTranscript.setAttribute("lang", d.lang);
      d.segments.forEach(function (seg) {
        if (seg.key) {
          var mark = document.createElement("mark");
          mark.dataset.q = seg.key;
          mark.textContent = seg.text;
          heroSheetTranscript.appendChild(mark);
        } else {
          heroSheetTranscript.appendChild(document.createTextNode(seg.text));
        }
      });
    }

    if (heroEvidenceChips) {
      heroEvidenceChips.textContent = "";
      d.chips.forEach(function (chip, idx) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ev-chip" + (idx === 0 ? " is-active" : "");
        btn.dataset.ev = chip.key;
        btn.textContent = chip.label;
        btn.addEventListener("click", function () {
          highlightHeroKey(chip.key);
        });
        heroEvidenceChips.appendChild(btn);
      });
      if (d.chips.length) highlightHeroKey(d.chips[0].key);
    }
  }

  if (heroDayTabs) {
    heroDayTabs.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-day]");
      if (!btn) return;
      heroDayTabs.querySelectorAll("button[data-day]").forEach(function (b) {
        var active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      renderHeroDay(btn.dataset.day);
    });
  }

  if (heroSimBtn) {
    heroSimBtn.addEventListener("click", function () {
      if (simTimer) {
        stopHeroSim();
        return;
      }
      var d = HERO_DAYS[activeHeroDay];
      var sec = 0;
      heroSimBtn.classList.add("is-playing");
      if (heroWave) heroWave.classList.add("is-playing");
      if (heroSimLabel) heroSimLabel.textContent = "Listening...";
      if (heroVoiceTime) heroVoiceTime.textContent = "0:00";

      var chipIdx = 0;
      simTimer = setInterval(function () {
        sec += 1;
        if (heroVoiceTime) heroVoiceTime.textContent = "0:" + (sec < 10 ? "0" : "") + sec;
        if (sec % 2 === 0 && d.chips.length) {
          chipIdx = (chipIdx + 1) % d.chips.length;
          highlightHeroKey(d.chips[chipIdx].key);
        }
        if (sec >= 6) {
          stopHeroSim();
        }
      }, 650);
    });
  }

  renderHeroDay("gu");

  /* ==================== ASK YOUR DIARY TOGGLE ==================== */
  var askToggle = document.getElementById("askToggle");
  var askQ = document.getElementById("askQ");
  var askA = document.getElementById("askA");
  var askCite = document.getElementById("askCite");

  var ASK_DATA = {
    hit: {
      q: "When did I last talk to Baa, and how was I feeling?",
      a: "You spoke with Baa on the morning of 19 December. She reminded you to drink warm milk in the cold, which made you miss home even though work was busy. You finished your pending task and went for an evening walk.",
      cite: "From Saturday, 19 Dec — બા નો ફોન, ગરમ દૂધ"
    },
    miss: {
      q: "Did I write anything about a Goa trip this year?",
      a: "No matching entry found in your diary. Aaj does not guess when there is no record to cite.",
      cite: "No entries matched"
    }
  };

  if (askToggle) {
    askToggle.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-ask]");
      if (!btn) return;
      askToggle.querySelectorAll("button[data-ask]").forEach(function (b) {
        var active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      var item = ASK_DATA[btn.dataset.ask] || ASK_DATA.hit;
      if (askQ) askQ.textContent = item.q;
      if (askA) askA.textContent = item.a;
      if (askCite) askCite.textContent = item.cite;
    });
  }

  /* ==================== WEEKLY LETTER & READ-ALOUD ==================== */
  var letterLangToggle = document.getElementById("letterLangToggle");
  var letterBody = document.getElementById("letterBody");
  var letterPlayBtn = document.getElementById("letterPlayBtn");
  var letterFill = document.getElementById("letterFill");
  var letterTime = document.getElementById("letterTime");

  var LETTERS = {
    en: {
      lang: "en",
      text: "This week had weight in the middle, yet you kept coming back to small anchors—a morning call with Baa, half an hour offline when the headache hit, and finishing what lingered before your walk."
    },
    gu: {
      lang: "gu",
      text: "આ અઠવાડિયે વચ્ચે થોડો ભાર લાગ્યો, છતાં તમે નાની નાની વાતોમાં શાંતિ શોધી લીધી — સવારે બા સાથેની વાત, માથાના દુખાવામાં અડધો કલાક ફોનથી દૂર રહેવું, અને ચાલવા નીકળતાં પહેલાં અધૂરું કામ પૂરું કરવું."
    },
    hi: {
      lang: "hi",
      text: "इस हफ्ते के बीच में थोड़ी थकान रही, फिर भी आप छोटे-छोटे सहारों पर लौटते रहे — सुबह बा से बात, सिरदर्द में आधे घंटे फोन से दूरी, और शाम की सैर से पहले अटका हुआ काम पूरा करना।"
    }
  };

  var letterTimer = null;
  var letterSec = 0;

  function stopLetterAudio() {
    if (letterTimer) {
      clearInterval(letterTimer);
      letterTimer = null;
    }
    if (letterPlayBtn) letterPlayBtn.textContent = "Play read-aloud";
  }

  if (letterLangToggle) {
    letterLangToggle.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-l]");
      if (!btn) return;
      letterLangToggle.querySelectorAll("button[data-l]").forEach(function (b) {
        var active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", active ? "true" : "false");
      });
      var l = LETTERS[btn.dataset.l] || LETTERS.en;
      if (letterBody) {
        letterBody.textContent = l.text;
        letterBody.setAttribute("lang", l.lang);
      }
      stopLetterAudio();
      letterSec = 0;
      if (letterFill) letterFill.style.width = "0%";
      if (letterTime) letterTime.textContent = "0:00 / 0:38";
    });
  }

  if (letterPlayBtn) {
    letterPlayBtn.addEventListener("click", function () {
      if (letterTimer) {
        stopLetterAudio();
        return;
      }
      if (letterSec >= 38) letterSec = 0;
      letterPlayBtn.textContent = "Pause read-aloud";
      letterTimer = setInterval(function () {
        letterSec += 1;
        var pct = Math.min(100, (letterSec / 38) * 100);
        if (letterFill) letterFill.style.width = pct + "%";
        if (letterTime) {
          letterTime.textContent = "0:" + (letterSec < 10 ? "0" : "") + letterSec + " / 0:38";
        }
        if (letterSec >= 38) stopLetterAudio();
      }, 220);
    });
  }

  /* ==================== LIVE CLIENT-SIDE PLAYGROUND ==================== */
  var sandboxPresets = document.getElementById("sandboxPresets");
  var sandboxText = document.getElementById("sandboxText");
  var sbLangBadge = document.getElementById("sbLangBadge");
  var sbWordCount = document.getElementById("sbWordCount");
  var sbTitle = document.getElementById("sbTitle");
  var sbMood = document.getElementById("sbMood");
  var sbSummary = document.getElementById("sbSummary");
  var sbChips = document.getElementById("sbChips");
  var sbWin = document.getElementById("sbWin");
  var sbIntent = document.getElementById("sbIntent");

  var PRESETS = {
    gu: {
      text: "આજે સવારે બા સાથે ફોન પર વાત થઈ. એમણે કહ્યું કે ઠંડીમાં ગરમ દૂધ પીને સૂઈ જજે, અને મને અચાનક ઘર બહુ યાદ આવ્યું. ઓફિસમાં કામ ઘણું હતું, પણ સાંજે અધૂરું કામ પૂરું કર્યું અને ચાલવા ગયો. કાલે વહેલા ઊઠીને ચાલવા જવું છે.",
      title: "બા નો ફોન, ગરમ દૂધ",
      mood: "Mixed",
      summary: "A morning call with Baa brought a wave of homesickness on a busy work day, balanced by finishing a pending task and taking an evening walk.",
      chips: ["Baa", "Family", "Work", "Home"],
      win: "અધૂરું કામ પૂરું કર્યું",
      intent: "કાલે વહેલા ઊઠીને ચાલવા જવું છે"
    },
    hi: {
      text: "आज सुबह से बहुत थकान थी और दोपहर में सिरदर्द हो गया। फिर अमन के साथ छत पर चाय पी और आधे घंटे फोन दूर रखा, तो थोड़ा हल्का लगा। कल सुबह सबसे ज़रूरी काम पहले निपटाना है।",
      title: "भारी दिन, शाम की चाय",
      mood: "Tired",
      summary: "A heavy, tiring afternoon eased after tea on the terrace with Aman and half an hour away from the phone.",
      chips: ["Aman", "Rest", "Energy"],
      win: "आधे घंटे फोन दूर रखकर आराम किया",
      intent: "कल सुबह सबसे ज़रूरी काम पहले निपटाना है"
    },
    hinglish: {
      text: "Aaj ka din kaafi hectic tha, teen ghante bug fix mein nikal gaye. Finally release ship ho gaya before dinner, aur phir Mummy se aaram se baat ki. Kal morning mein hard task pehle karunga.",
      title: "Late deploy, quiet evening call",
      mood: "Relieved",
      summary: "Three hours of debugging paid off with a release before dinner, leaving room for an unhurried call with Mummy.",
      chips: ["Mummy", "Work", "Release"],
      win: "Shipped the build before dinner",
      intent: "Start the hard task first thing tomorrow"
    }
  };

  function detectLang(str) {
    if (/[\u0A80-\u0AFF]/.test(str)) return "Gujarati";
    if (/[\u0900-\u097F]/.test(str)) return "Hindi";
    if (/\b(aaj|kal|tha|thi|hai|mein|aur|phir|karunga|kaafi|baat|mummy|papa|chai)\b/i.test(str)) {
      return "Hinglish";
    }
    return "English";
  }

  function renderChips(list) {
    if (!sbChips) return;
    sbChips.textContent = "";
    list.forEach(function (label) {
      var span = document.createElement("span");
      span.className = "ev-chip ev-chip-static";
      span.textContent = label;
      sbChips.appendChild(span);
    });
  }

  function updatePlaygroundFromText(raw, presetKey) {
    var text = (raw || "").trim();
    var words = text ? text.split(/\s+/).length : 0;
    if (sbWordCount) sbWordCount.textContent = words + (words === 1 ? " word" : " words");
    if (sbLangBadge) sbLangBadge.textContent = "Detected: " + detectLang(text);

    if (presetKey && PRESETS[presetKey] && text === PRESETS[presetKey].text) {
      var p = PRESETS[presetKey];
      if (sbTitle) sbTitle.textContent = p.title;
      if (sbMood) sbMood.textContent = p.mood;
      if (sbSummary) sbSummary.textContent = p.summary;
      if (sbWin) sbWin.textContent = p.win;
      if (sbIntent) sbIntent.textContent = p.intent;
      renderChips(p.chips);
      return;
    }

    if (!text) {
      if (sbTitle) sbTitle.textContent = "Your day appears here";
      if (sbMood) sbMood.textContent = "Waiting";
      if (sbSummary) sbSummary.textContent = "Type a few words on the left to see how Aaj structures a diary entry.";
      if (sbWin) sbWin.textContent = "Mention one small thing that went well.";
      if (sbIntent) sbIntent.textContent = "Add one thing you want for tomorrow.";
      renderChips(["Your words"]);
      return;
    }

    var firstSentence = text.split(/[.!?।\n]/)[0].trim();
    var shortTitle = firstSentence.split(/\s+/).slice(0, 6).join(" ");
    if (sbTitle) sbTitle.textContent = shortTitle || "Today's note";

    var lower = text.toLowerCase();
    var mood = "Calm";
    if (/tired|thak|headache|hectic|stress|थकान|સખત/.test(lower)) mood = "Tired";
    else if (/happy|great|good|ship|peace|ખુશ|अच्छा/.test(lower)) mood = "Good";
    else if (/miss|yaad|યાદ|sad/.test(lower)) mood = "Mixed";
    if (sbMood) sbMood.textContent = mood;

    if (sbSummary) sbSummary.textContent = text;
    if (sbWin) sbWin.textContent = "Captured in your own words without switching languages.";
    if (sbIntent) sbIntent.textContent = "Open Aaj to save this entry with full voice transcription.";

    var found = [];
    if (/baa|બા|mummy|mom|papa|home|ઘર|घर/i.test(text)) found.push("Family");
    if (/work|office|bug|deploy|કામ|काम/i.test(text)) found.push("Work");
    if (/tea|chai|walk|ચા|चाय|ચાલવા/i.test(text)) found.push("Routine");
    if (!found.length) found.push(detectLang(text));
    renderChips(found);
  }

  var activePreset = "gu";
  if (sandboxPresets) {
    sandboxPresets.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-preset]");
      if (!btn) return;
      activePreset = btn.dataset.preset;
      sandboxPresets.querySelectorAll("button[data-preset]").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      if (sandboxText && PRESETS[activePreset]) {
        sandboxText.value = PRESETS[activePreset].text;
        updatePlaygroundFromText(sandboxText.value, activePreset);
      }
    });
  }

  if (sandboxText) {
    sandboxText.value = PRESETS.gu.text;
    updatePlaygroundFromText(sandboxText.value, "gu");
    sandboxText.addEventListener("input", function () {
      updatePlaygroundFromText(sandboxText.value, activePreset);
    });
  }

  /* ==================== COPY LOCAL COMMAND ==================== */
  var copyCmdBtn = document.getElementById("copyCmdBtn");
  var cmdCode = document.getElementById("cmdCode");
  if (copyCmdBtn && cmdCode) {
    copyCmdBtn.addEventListener("click", function () {
      var text = cmdCode.textContent || "";
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          copyCmdBtn.textContent = "Copied";
          setTimeout(function () { copyCmdBtn.textContent = "Copy command"; }, 1800);
        });
      }
    });
  }
})();
