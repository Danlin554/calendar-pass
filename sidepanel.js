(function () {
  "use strict";

  // ===== 常數 =====
  const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"];
  const WEEKDAY_FULL = [
    "星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六",
  ];

  const DEFAULT_SETTINGS = {
    weekStart: 0,
    colorToday: "#4285f4",
    colorHoliday: "#e8a735",
    colorWeekend: "#8b2020",
  };

  // ===== 狀態 =====
  let holidays = {};
  let settings = { ...DEFAULT_SETTINGS };
  let viewYear, viewMonth; // 目前顯示的年月

  // ===== DOM 元素 =====
  const $ = (sel) => document.querySelector(sel);
  const todayDateEl = $("#today-date");
  const todayWeekdayEl = $("#today-weekday");
  const monthLabel = $("#month-label");
  const weekdayHeader = $("#weekday-header");
  const calendarGrid = $("#calendar-grid");
  const tooltip = $("#holiday-tooltip");
  const settingsDrawer = $("#settings-drawer");

  // ===== 初始化 =====
  async function init() {
    await loadHolidays();
    await loadSettings();

    const today = new Date();
    viewYear = today.getFullYear();
    viewMonth = today.getMonth();

    renderTodayInfo(today);
    renderCalendar();
    bindEvents();
  }

  // ===== 載入假日資料 =====
  async function loadHolidays() {
    try {
      const res = await fetch("holidays.json");
      holidays = await res.json();
    } catch (e) {
      console.warn("無法載入假日資料:", e);
      holidays = {};
    }
  }

  // ===== 設定相關 =====
  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get("calendarSettings");
      if (stored.calendarSettings) {
        settings = { ...DEFAULT_SETTINGS, ...stored.calendarSettings };
      }
    } catch {
      // 非 Chrome 環境或尚無儲存資料，使用預設值
    }
    applySettings();
  }

  async function saveSettings() {
    try {
      await chrome.storage.local.set({ calendarSettings: settings });
    } catch {
      // 非 Chrome 環境，忽略
    }
    applySettings();
    renderCalendar();
  }

  function applySettings() {
    document.documentElement.style.setProperty("--color-today", settings.colorToday);
    document.documentElement.style.setProperty("--color-holiday", settings.colorHoliday);
    document.documentElement.style.setProperty("--color-weekend", settings.colorWeekend);

    // 同步設定 UI
    $("#setting-week-start").value = settings.weekStart;
    $("#color-today").value = settings.colorToday;
    $("#color-holiday").value = settings.colorHoliday;
    $("#color-weekend").value = settings.colorWeekend;
  }

  // ===== 渲染今日資訊 =====
  function renderTodayInfo(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    todayDateEl.textContent = `${y}/${m}/${d}`;
    todayWeekdayEl.textContent = WEEKDAY_FULL[date.getDay()];
  }

  // ===== 渲染月曆 =====
  function renderCalendar() {
    renderWeekdayHeader();
    renderDays();
    monthLabel.textContent = `${viewYear} 年 ${viewMonth + 1} 月`;
  }

  function renderWeekdayHeader() {
    weekdayHeader.innerHTML = "";
    for (let i = 0; i < 7; i++) {
      const idx = (settings.weekStart + i) % 7;
      const cell = document.createElement("div");
      cell.className = "weekday-cell";
      cell.textContent = WEEKDAY_NAMES[idx];
      if (idx === 0 || idx === 6) {
        cell.classList.add("weekend");
      }
      weekdayHeader.appendChild(cell);
    }
  }

  function renderDays() {
    calendarGrid.innerHTML = "";

    const today = new Date();
    const todayStr = formatDateKey(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    );

    const firstDay = new Date(viewYear, viewMonth, 1);
    const lastDay = new Date(viewYear, viewMonth + 1, 0);
    const daysInMonth = lastDay.getDate();

    // 第一天是星期幾（相對於 weekStart 的偏移）
    let startOffset = (firstDay.getDay() - settings.weekStart + 7) % 7;

    // 上個月要補的天數
    const prevMonthLastDay = new Date(viewYear, viewMonth, 0).getDate();

    // 總共需要幾格（至少顯示完整週）
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    for (let i = 0; i < totalCells; i++) {
      const cell = document.createElement("div");
      cell.className = "day-cell";

      let year, month, day;

      if (i < startOffset) {
        // 上個月
        day = prevMonthLastDay - startOffset + 1 + i;
        month = viewMonth - 1;
        year = viewYear;
        if (month < 0) { month = 11; year--; }
        cell.classList.add("other-month");
      } else if (i >= startOffset + daysInMonth) {
        // 下個月
        day = i - startOffset - daysInMonth + 1;
        month = viewMonth + 1;
        year = viewYear;
        if (month > 11) { month = 0; year++; }
        cell.classList.add("other-month");
      } else {
        // 本月
        day = i - startOffset + 1;
        month = viewMonth;
        year = viewYear;
      }

      const dateKey = formatDateKey(year, month, day);
      const dayOfWeek = new Date(year, month, day).getDay();

      // 週末
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        cell.classList.add("weekend");
      }

      // 國定假日
      const holidayName = getHoliday(year, month, day);
      if (holidayName) {
        cell.classList.add("holiday");

        // 小圓點
        const dot = document.createElement("span");
        dot.className = "holiday-dot";
        cell.appendChild(dot);

        // Tooltip 事件
        cell.addEventListener("mouseenter", (e) => showTooltip(e, holidayName));
        cell.addEventListener("mouseleave", hideTooltip);
        cell.addEventListener("mousemove", moveTooltip);
      }

      // 今天
      if (dateKey === todayStr) {
        cell.classList.add("today");
      }

      const dayText = document.createElement("span");
      dayText.textContent = day;
      cell.prepend(dayText);

      calendarGrid.appendChild(cell);
    }
  }

  // ===== 假日查詢 =====
  function getHoliday(year, month, day) {
    const yearData = holidays[String(year)];
    if (!yearData) return null;
    const key =
      String(month + 1).padStart(2, "0") +
      "-" +
      String(day).padStart(2, "0");
    return yearData[key] || null;
  }

  function formatDateKey(year, month, day) {
    return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  // ===== Tooltip =====
  function showTooltip(e, text) {
    tooltip.textContent = text;
    tooltip.style.display = "block";
    positionTooltip(e);
  }

  function moveTooltip(e) {
    positionTooltip(e);
  }

  function hideTooltip() {
    tooltip.style.display = "none";
  }

  function positionTooltip(e) {
    const x = e.clientX + 12;
    const y = e.clientY - 30;
    tooltip.style.left = x + "px";
    tooltip.style.top = y + "px";
  }

  // ===== 事件綁定 =====
  function bindEvents() {
    // 月份切換
    $("#btn-prev").addEventListener("click", () => {
      viewMonth--;
      if (viewMonth < 0) { viewMonth = 11; viewYear--; }
      renderCalendar();
    });

    $("#btn-next").addEventListener("click", () => {
      viewMonth++;
      if (viewMonth > 11) { viewMonth = 0; viewYear++; }
      renderCalendar();
    });

    $("#btn-today").addEventListener("click", () => {
      const today = new Date();
      viewYear = today.getFullYear();
      viewMonth = today.getMonth();
      renderCalendar();
    });

    // 設定抽屜
    $("#btn-settings").addEventListener("click", () => {
      settingsDrawer.classList.add("open");
    });

    $("#btn-close-settings").addEventListener("click", () => {
      settingsDrawer.classList.remove("open");
    });

    // 設定變更
    $("#setting-week-start").addEventListener("change", (e) => {
      settings.weekStart = parseInt(e.target.value, 10);
      saveSettings();
    });

    $("#color-today").addEventListener("input", (e) => {
      settings.colorToday = e.target.value;
      saveSettings();
    });

    $("#color-holiday").addEventListener("input", (e) => {
      settings.colorHoliday = e.target.value;
      saveSettings();
    });

    $("#color-weekend").addEventListener("input", (e) => {
      settings.colorWeekend = e.target.value;
      saveSettings();
    });

    // 恢復預設
    $("#btn-reset-settings").addEventListener("click", () => {
      settings = { ...DEFAULT_SETTINGS };
      saveSettings();
    });
  }

  // ===== 啟動 =====
  init();
})();
