import { auth, db, firebaseConfig, geminiModel, isFirebaseConfigured, wasteCategories } from "./firebase.js";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const byId = (id) => document.getElementById(id);
const authView = byId("auth-view");
const appView = byId("app-view");
const authForm = byId("auth-form");
const fileInput = byId("image-input");
const cameraInput = byId("camera-input");
const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageBytes = 8 * 1024 * 1024;
const categoryIcons = {
  Plastic: "package",
  Paper: "file-text",
  Metal: "cog",
  Glass: "wine",
  Organic: "apple",
  "E-waste": "cpu",
  "Other waste": "recycle"
};

let authMode = "signin";
let activeUser = null;
let activeProfile = null;
let selectedFile = null;
let previewUrl = null;
let analysisBusy = false;

const adviceByCategory = {
  Plastic: {
    recycle: "Empty and rinse it, then check whether your local program accepts this packaging type.",
    reuse: "Reuse a clean, sturdy container where practical; avoid reusing damaged or food-unsafe plastics.",
    disposal: "If it is not accepted locally, place it in residual waste rather than contaminating recycling."
  },
  Paper: {
    recycle: "Keep it clean and dry. Flatten cardboard and remove non-paper tape when practical.",
    reuse: "Use blank sides for notes, or reuse a sturdy box before recycling it.",
    disposal: "Greasy or food-soiled paper may not be recyclable; check local composting options."
  },
  Metal: {
    recycle: "Empty and rinse it. Check local rules for cans and scrap metal.",
    reuse: "Clean containers can be repurposed for storage if safe and undamaged.",
    disposal: "Take large or sharp metal items to an appropriate collection point."
  },
  Glass: {
    recycle: "Empty and rinse it. Separate colors only if your local program asks you to.",
    reuse: "A clean, intact jar or bottle can be reused for storage.",
    disposal: "Broken glass needs careful wrapping and may not belong in curbside recycling."
  },
  Organic: {
    recycle: "Put suitable food and garden scraps in a municipal or home composting program.",
    reuse: "Consider home composting for eligible scraps; check what your system accepts.",
    disposal: "If composting is unavailable, use your local organics collection guidance."
  },
  "E-waste": {
    recycle: "Use an electronics, battery, or household hazardous-waste collection point.",
    reuse: "If it still works, consider repair, donation, or reputable refurbishment.",
    disposal: "Do not put batteries or electronics in curbside bins; follow local drop-off rules."
  },
  "Other waste": {
    recycle: "Check your local waste authority's sorting guide before placing it in recycling.",
    reuse: "Consider repair, donation, or reuse if the item is clean and safe.",
    disposal: "Use residual waste only after checking whether specialist collection is needed."
  }
};

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `toast${isError ? " is-error" : ""}`;
  toast.textContent = message;
  byId("toast-region").append(toast);
  window.setTimeout(() => {
    toast.classList.add("is-leaving");
    window.setTimeout(() => toast.remove(), 220);
  }, 4200);
}

function setAuthError(message = "") {
  byId("auth-error").textContent = message;
}

function friendlyAuthError(error) {
  const messages = {
    "auth/invalid-email": "Enter a valid email address.",
    "auth/invalid-credential": "That email and password combination was not recognized.",
    "auth/user-not-found": "No account was found for that email. Create an account to get started.",
    "auth/wrong-password": "That email and password combination was not recognized.",
    "auth/email-already-in-use": "An account already uses this email. Try signing in instead.",
    "auth/weak-password": "Choose a password with at least 6 characters.",
    "auth/too-many-requests": "There have been too many attempts. Wait a little and try again.",
    "auth/network-request-failed": "A network error interrupted the request. Check your connection and try again."
  };
  return messages[error.code] || "We couldn't complete that request. Check your details and try again.";
}

function setAuthMode(mode) {
  authMode = mode;
  const creating = mode === "signup";
  byId("auth-eyebrow").textContent = creating ? "A MORE THOUGHTFUL ROUTINE" : "WELCOME BACK";
  byId("auth-title").textContent = creating ? "Start with one small step." : "Good to see you.";
  byId("auth-lead").textContent = creating
    ? "Create your account and keep your sorting history in one place."
    : "Sign in to pick up where you left off.";
  byId("name-field").classList.toggle("is-hidden", !creating);
  byId("display-name").required = creating;
  byId("password").autocomplete = creating ? "new-password" : "current-password";
  byId("auth-submit").querySelector("span").textContent = creating ? "Create account" : "Sign in";
  byId("auth-switch-copy").textContent = creating ? "Already have an account?" : "New to Waste to Worth?";
  byId("auth-switch").textContent = creating ? "Sign in" : "Create an account";
  setAuthError();
}

function getInitials(name = "W") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "W";
}

function setUserLabels(user, profile = {}) {
  const name = profile.name || user.displayName || "Waste to Worth member";
  const initials = getInitials(name);
  byId("sidebar-name").textContent = name;
  byId("sidebar-email").textContent = user.email || "Signed in";
  byId("sidebar-avatar").textContent = initials;
  byId("topbar-avatar").textContent = initials;
  byId("profile-avatar").textContent = initials;
  byId("profile-heading").textContent = name;
  byId("profile-name").value = profile.name || user.displayName || "";
  byId("profile-email").value = user.email || "";
  byId("welcome-title").textContent = `A little more mindful, ${name.split(" ")[0]}.`;
}

function setDateLabels() {
  const now = new Date();
  const longDate = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(now);
  byId("welcome-date").textContent = longDate;
  byId("today-label").textContent = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(now);
}

function formatDate(value) {
  const date = value?.toDate ? value.toDate() : value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "Just now";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function setPage(page) {
  const pages = ["overview", "history", "profile", "admin"];
  if (page === "admin" && activeProfile?.role !== "admin") page = "overview";
  for (const name of pages) {
    const pageElement = byId(`${name}-page`);
    if (pageElement) pageElement.classList.toggle("is-hidden", name !== page);
    const navElement = document.querySelector(`.nav-link[data-page="${name}"]`);
    if (navElement) navElement.classList.toggle("is-active", name === page);
  }
  const labels = { overview: "Overview", history: "My history", profile: "My profile", admin: "Admin overview" };
  byId("page-crumb").textContent = labels[page] || "Overview";
  byId("sidebar").classList.remove("is-open");
  byId("mobile-menu").setAttribute("aria-expanded", "false");
  if (page === "history") loadHistory();
  if (page === "admin") loadAdminOverview();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function categoryMark(category) {
  const mark = document.createElement("span");
  mark.className = "category-mark";
  const icon = document.createElement("i");
  icon.setAttribute("data-lucide", categoryIcons[category] || "recycle");
  mark.append(icon);
  return mark;
}

function renderRecent(items) {
  const container = byId("recent-list");
  container.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty-list";
    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", "layers-2");
    const text = document.createElement("span");
    text.textContent = "Your analyzed items will show up here.";
    empty.append(icon, text);
    container.append(empty);
    refreshIcons();
    return;
  }

  for (const item of items.slice(0, 4)) {
    const row = document.createElement("div");
    row.className = "recent-row";
    const main = document.createElement("div");
    main.className = "recent-row__main";
    const title = document.createElement("strong");
    title.textContent = item.category;
    const date = document.createElement("small");
    date.textContent = formatDate(item.createdAt);
    main.append(title, date);
    const score = document.createElement("span");
    score.className = "recent-row__score";
    score.textContent = `${Math.round((item.confidence || 0) * 100)}% score`;
    row.append(categoryMark(item.category), main, score);
    container.append(row);
  }
  refreshIcons();
}

function renderHistory(items) {
  byId("history-count").textContent = String(items.length);
  byId("history-total").textContent = `${items.length} ${items.length === 1 ? "item" : "items"}`;
  const container = byId("history-list");
  container.replaceChildren();
  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty-list";
    const icon = document.createElement("i");
    icon.setAttribute("data-lucide", "history");
    const text = document.createElement("span");
    text.textContent = "No items analyzed yet.";
    empty.append(icon, text);
    container.append(empty);
    refreshIcons();
    return;
  }

  for (const item of items) {
    const row = document.createElement("div");
    row.className = "history-row";
    const title = document.createElement("div");
    title.className = "history-row__title";
    const category = document.createElement("strong");
    category.textContent = item.category;
    const filename = document.createElement("small");
    filename.textContent = item.fileName || "Image analysis";
    title.append(category, filename);
    const advice = document.createElement("span");
    advice.className = "history-row__advice";
    advice.textContent = item.advice?.recycle || "Sorting guidance saved with this analysis.";
    const date = document.createElement("span");
    date.className = "history-row__date";
    date.textContent = formatDate(item.createdAt);
    const score = document.createElement("span");
    score.className = "history-row__score";
    score.textContent = `${Math.round((item.confidence || 0) * 100)}% score`;
    row.append(categoryMark(item.category), title, advice, score, date);
    container.append(row);
  }
  refreshIcons();
}

function updateMetrics(items) {
  byId("metric-total").textContent = String(items.length);
  if (!items.length) {
    byId("metric-top").textContent = "—";
    byId("metric-top-hint").textContent = "Your most sorted material";
    byId("metric-latest").textContent = "—";
    byId("metric-latest-date").textContent = "Your latest analysis";
    return;
  }
  const counts = new Map();
  for (const item of items) counts.set(item.category, (counts.get(item.category) || 0) + 1);
  const [category, count] = [...counts.entries()].sort((left, right) => right[1] - left[1])[0];
  byId("metric-top").textContent = category;
  byId("metric-top-hint").textContent = `${count} ${count === 1 ? "item" : "items"} in this category`;
  byId("metric-latest").textContent = items[0].category;
  byId("metric-latest-date").textContent = formatDate(items[0].createdAt);
}

async function loadHistory() {
  if (!activeUser || !db) return;
  try {
    const recordsQuery = query(
      collection(db, "users", activeUser.uid, "submissions"),
      orderBy("createdAt", "desc"),
      limit(50)
    );
    const snapshot = await getDocs(recordsQuery);
    const items = snapshot.docs.map((record) => ({ id: record.id, ...record.data() }));
    updateMetrics(items);
    renderRecent(items);
    renderHistory(items);
  } catch (error) {
    showToast(`Could not load your history: ${error.message}`, true);
  }
}

async function openUser(user) {
  activeUser = user;
  activeProfile = {};
  authView.classList.add("is-hidden");
  appView.classList.remove("is-hidden");
  setDateLabels();
  setUserLabels(user);

  try {
    const profileRef = doc(db, "users", user.uid);
    const profileSnapshot = await getDoc(profileRef);
    if (profileSnapshot.exists()) {
      activeProfile = profileSnapshot.data();
    } else {
      activeProfile = {
        uid: user.uid,
        name: user.displayName || "Waste to Worth member",
        email: user.email || "",
        role: "user",
        createdAt: serverTimestamp()
      };
      await setDoc(profileRef, activeProfile);
    }
  } catch (error) {
    showToast(`Your profile could not be loaded: ${error.message}`, true);
  }

  setUserLabels(user, activeProfile);
  byId("admin-nav").classList.toggle("is-hidden", activeProfile.role !== "admin");
  await loadHistory();
  setPage("overview");
}

function showAuth() {
  activeUser = null;
  activeProfile = null;
  appView.classList.add("is-hidden");
  authView.classList.remove("is-hidden");
  byId("admin-nav").classList.add("is-hidden");
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = null;
  selectedFile = null;
  setSelectedFile(null);
}

function setSelectedFile(file) {
  selectedFile = file;
  const hasFile = Boolean(file);
  byId("upload-empty").classList.toggle("is-hidden", hasFile);
  byId("upload-preview").classList.toggle("is-hidden", !hasFile);
  byId("analyze-button").disabled = !hasFile || analysisBusy || !isFirebaseConfigured;
  if (file) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    byId("preview-image").src = previewUrl;
    byId("preview-name").textContent = file.name;
  } else {
    byId("preview-image").removeAttribute("src");
    byId("preview-name").textContent = "";
  }
}

function chooseFile(file) {
  if (!file) return;
  if (!allowedTypes.includes(file.type)) {
    showToast("Choose a JPG, PNG, or WebP image.", true);
    return;
  }
  if (file.size > maxImageBytes) {
    showToast("Images must be smaller than 8 MB.", true);
    return;
  }
  setSelectedFile(file);
  byId("upload-status").textContent = "Image ready to analyze.";
  byId("upload-status").className = "upload-status";
}

function renderClassification(result) {
  byId("result-empty").classList.add("is-hidden");
  byId("result-content").classList.remove("is-hidden");
  byId("result-status").textContent = "ANALYSIS COMPLETE";
  byId("result-category").textContent = result.category;
  byId("result-confidence").textContent = `${Math.round(result.confidence * 100)}%`;
  byId("confidence-fill").style.width = `${Math.round(result.confidence * 100)}%`;
  byId("result-model-note").textContent = "Gemini confidence estimate · not calibrated";
  byId("result-label").textContent = `Matched: ${result.label}`;
  byId("advice-recycle").textContent = result.advice.recycle;
  byId("advice-reuse").textContent = result.advice.reuse;
  byId("advice-disposal").textContent = result.advice.disposal;
  refreshIcons();
}

function isRetryableGeminiError(error) {
  const status = Number(
    error?.customErrorData?.status ?? error?.customData?.status
  );
  const details =
    error?.customErrorData?.errorDetails ?? error?.customData?.errorDetails;

  let detailsText = "";
  try {
    detailsText =
      typeof details === "string" ? details : JSON.stringify(details ?? "");
  } catch {
    // Status and message checks below still apply.
  }

  const message = `${error?.message ?? ""} ${detailsText}`;

  return status === 429
    || status === 503
    || /GEMINI_DEVELOPER_OVERLOADED|Deadline expired before operation could complete/i.test(message);
}

async function generateGeminiContentWithRetry(content) {
  const maxRetries = 2;

  for (let retry = 0; ; retry += 1) {
    try {
      return await geminiModel.generateContent(content);
    } catch (error) {
      if (retry >= maxRetries || !isRetryableGeminiError(error)) {
        throw error;
      }

      await new Promise((resolve) => {
        window.setTimeout(resolve, retry === 0 ? 500 : 1000);
      });
    }
  }
}

async function analyzeImage() {
  if (!selectedFile || analysisBusy || !activeUser) return;
  if (!geminiModel) {
    showToast("Configure Firebase AI Logic and App Check before analyzing images.", true);
    return;
  }
  analysisBusy = true;
  byId("analyze-button").disabled = true;
  byId("analyze-button").querySelector("span").textContent = "Analyzing…";
  byId("upload-status").className = "upload-status";
  byId("upload-status").textContent = "Analyzing your image with Gemini…";
  byId("result-status").textContent = "ANALYZING IMAGE";

  try {
    const imageData = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("The selected image could not be read."));
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.readAsDataURL(selectedFile);
    });
    const prompt = `Classify the main discarded item in this photo as exactly one of: ${wasteCategories.join(", ")}. Return JSON with category, confidence (a number from 0 to 1), and item (a short description). Do not guess a specific material if the image does not show it clearly.`;
    const result = await generateGeminiContentWithRetry([
      prompt,
      { inlineData: { data: imageData, mimeType: selectedFile.type } }
    ]);
    const classification = JSON.parse(result.response.text());
    if (!wasteCategories.includes(classification.category)
      || !Number.isFinite(classification.confidence)
      || classification.confidence < 0
      || classification.confidence > 1) {
      throw new Error("Gemini returned an invalid classification. Please try a clearer photo.");
    }
    const savedResult = {
      category: classification.category,
      confidence: classification.confidence,
      label: typeof classification.item === "string" ? classification.item.slice(0, 160) : classification.category,
      model: "gemini-3.1-flash-lite",
      advice: adviceByCategory[classification.category]
    };
    renderClassification(savedResult);
    await addDoc(collection(db, "users", activeUser.uid, "submissions"), {
      ...savedResult,
      fileName: selectedFile.name.slice(0, 180),
      createdAt: serverTimestamp()
    });
    byId("upload-status").textContent = "Analysis complete and saved to your history.";
    byId("upload-status").classList.add("is-success");
    await loadHistory();
    showToast(`${savedResult.category} identified and saved to your history.`);
  } catch (error) {
    byId("result-status").textContent = "ANALYSIS NOT COMPLETE";
    const message = /403|app.?check/i.test(error.message)
      ? `Firebase rejected the App Check debug token stored for ${globalThis.location.origin}. Register this origin's token under the Firebase web app with ID ${firebaseConfig.appId} in Security → App Check → Apps → Manage debug tokens. Tokens are specific to both the app and origin (host and port).`
      : error.message;
    byId("upload-status").textContent = message;
    byId("upload-status").classList.add("is-error");
    showToast(message, true);
  } finally {
    analysisBusy = false;
    byId("analyze-button").disabled = !selectedFile || !isFirebaseConfigured;
    byId("analyze-button").querySelector("span").textContent = "Analyze item";
  }
}

async function saveProfile(event) {
  event.preventDefault();
  const name = byId("profile-name").value.trim();
  const status = byId("profile-status");
  status.className = "profile-status";
  status.textContent = "";
  if (!name) {
    status.textContent = "Enter a display name.";
    status.classList.add("is-error");
    return;
  }
  try {
    await updateProfile(activeUser, { displayName: name });
    await updateDoc(doc(db, "users", activeUser.uid), { name, updatedAt: serverTimestamp() });
    activeProfile.name = name;
    setUserLabels(activeUser, activeProfile);
    status.textContent = "Your profile has been updated.";
  } catch (error) {
    status.textContent = error.message || "Your profile could not be updated.";
    status.classList.add("is-error");
  }
}

async function loadAdminOverview() {
  if (activeProfile?.role !== "admin") return;
  byId("admin-users-body").innerHTML = '<tr><td colspan="4" class="table-empty">User management needs a trusted Firebase Admin service, which is not part of this browser-only app.</td></tr>';
  byId("admin-submissions-body").innerHTML = '<tr><td colspan="4" class="table-empty">Admin-wide submission access is disabled; your own history remains available.</td></tr>';
  byId("admin-user-count").textContent = "—";
  byId("admin-submission-count").textContent = "—";
}

function connectEvents() {
  byId("auth-switch").addEventListener("click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));
  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    setAuthError();
    if (!isFirebaseConfigured) {
      setAuthError("Add your Firebase web app settings in js/firebase.js before signing in.");
      return;
    }
    const email = byId("email").value.trim();
    const password = byId("password").value;
    const submit = byId("auth-submit");
    submit.disabled = true;
    try {
      if (authMode === "signup") {
        const name = byId("display-name").value.trim();
        if (!name) throw new Error("Enter your name to create an account.");
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(credential.user, { displayName: name });
        await setDoc(doc(db, "users", credential.user.uid), {
          uid: credential.user.uid,
          name,
          email,
          role: "user",
          createdAt: serverTimestamp()
        });
        showToast("Your account is ready. Welcome to Waste to Worth.");
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (error) {
      setAuthError(error.code ? friendlyAuthError(error) : error.message);
    } finally {
      submit.disabled = false;
    }
  });

  document.querySelectorAll("[data-page]").forEach((button) => {
    button.addEventListener("click", () => setPage(button.dataset.page));
  });
  byId("sign-out").addEventListener("click", () => signOut(auth).catch((error) => showToast(error.message, true)));
  byId("profile-form").addEventListener("submit", saveProfile);
  byId("mobile-menu").addEventListener("click", () => {
    const isOpen = byId("sidebar").classList.toggle("is-open");
    byId("mobile-menu").setAttribute("aria-expanded", String(isOpen));
  });
  byId("refresh-admin").addEventListener("click", loadAdminOverview);

  byId("choose-image").addEventListener("click", () => fileInput.click());
  byId("take-photo").addEventListener("click", () => cameraInput.click());
  fileInput.addEventListener("change", () => chooseFile(fileInput.files?.[0]));
  cameraInput.addEventListener("change", () => chooseFile(cameraInput.files?.[0]));
  byId("remove-image").addEventListener("click", (event) => {
    event.stopPropagation();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    setSelectedFile(null);
    byId("upload-status").textContent = "";
    fileInput.value = "";
    cameraInput.value = "";
  });
  byId("analyze-button").addEventListener("click", analyzeImage);
  byId("drop-zone").addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    if (!selectedFile) fileInput.click();
  });
  byId("drop-zone").addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && !selectedFile) {
      event.preventDefault();
      fileInput.click();
    }
  });
  byId("drop-zone").addEventListener("dragover", (event) => {
    event.preventDefault();
    byId("drop-zone").classList.add("is-dragging");
  });
  byId("drop-zone").addEventListener("dragleave", () => byId("drop-zone").classList.remove("is-dragging"));
  byId("drop-zone").addEventListener("drop", (event) => {
    event.preventDefault();
    byId("drop-zone").classList.remove("is-dragging");
    chooseFile(event.dataTransfer.files?.[0]);
  });
}

connectEvents();
setDateLabels();
setAuthMode("signin");
refreshIcons();

if (!isFirebaseConfigured) {
  byId("auth-submit").disabled = true;
  setAuthError("Set up Firebase first: add the web app configuration in js/firebase.js.");
} else {
  onAuthStateChanged(auth, (user) => {
    if (user) openUser(user);
    else showAuth();
  });
}
