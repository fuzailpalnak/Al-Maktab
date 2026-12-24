// Runs before the first paint, so a chosen reading theme does not flash white. See src/lib/settings.ts.
try {
  const { theme } = JSON.parse(localStorage.getItem("almaktab.settings") ?? "{}");
  const known = { sepia: "sepia", night: "night", dark: "night" }[theme];
  if (known && /^\/books\/\d+\/./.test(location.pathname)) document.documentElement.dataset.theme = known;
} catch { /* storage is off: paper */ }
