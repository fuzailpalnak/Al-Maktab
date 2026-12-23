// Runs before the first paint, so a chosen night mode does not flash white. See src/lib/settings.ts.
try {
  const { theme } = JSON.parse(localStorage.getItem("almaktab.settings") ?? "{}");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch { /* storage is off: follow the system */ }
