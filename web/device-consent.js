const STORAGE_KEY = "clipai-device-consent-v1";

const gate = document.getElementById("deviceConsentGate");
const optIn = document.getElementById("consentOptIn");
const localOnly = document.getElementById("consentContinueLocal");

function readChoice() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    const allowed = ["opt-in-pending-task-confirmation", "local-only"];
    return saved && allowed.includes(saved.choice) ? saved : null;
  } catch {
    return null;
  }
}

function saveChoice(choice) {
  // Consent alone never earns coins. Rewards require a verified completed task.

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      choice,
      savedAt: new Date().toISOString(),
      policyVersion: 1
    })
  );

  if (gate) {
    gate.hidden = true;
  }

  document.documentElement.classList.remove("consent-open");

  window.dispatchEvent(
    new CustomEvent("clipai:device-consent-changed", {
      detail: { choice }
    })
  );

}

function openGate() {
  if (gate) {
    gate.hidden = false;
  }
  document.documentElement.classList.add("consent-open");
}

if (optIn) {
  optIn.addEventListener("click", function () {
    saveChoice("opt-in-pending-task-confirmation");
  });
}

if (localOnly) {
  localOnly.addEventListener("click", function () {
    saveChoice("local-only");
  });
}

// Device-to-device task sharing is not part of the current local-first editor.
 // Do not block first-time entry with this legacy optional feature prompt.
 if (gate) gate.hidden = true;

const settingsButton = document.createElement("button");
settingsButton.type = "button";
settingsButton.className = "secondary-btn";
settingsButton.textContent = "إعدادات مشاركة الجهاز";
settingsButton.addEventListener("click", openGate);

const settingsHost = document.querySelector(".local-compute-heading");
if (settingsHost) {
  settingsHost.append(settingsButton);
}

window.addEventListener("storage", function (event) {
  if (event.key === STORAGE_KEY && !event.newValue) {
    openGate();
  }
});

export function getDeviceConsent() {
  const saved = readChoice();
  return saved ? saved.choice : "not-set";
}
