import { createApp } from "vue";
import App from "./App.vue";
import { errorDetails, logFailure } from "./log";

window.addEventListener("error", (event) => {
  logFailure("window.error", {
    message: event.message,
    source: event.filename,
    line: event.lineno,
  });
});
window.addEventListener("unhandledrejection", (event) => {
  logFailure("window.unhandledrejection", errorDetails(event.reason));
});
createApp(App).mount("#app");
