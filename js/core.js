// Cœur du Tirage d'hiver : normalisation, hasard, tirage, mots de passe,
// chiffrement (Web Crypto) et fichier identifiants.txt.
// Ce module ne touche jamais au DOM et n'écrit rien dans la console.

import { CONFIG } from "./config.js";
import { WORDS } from "./words.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

export const DATA_FORMAT = "tirage-hiver";
export const DATA_VERSION = 1;

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

function stripAccents(text) {
  return String(text)
    .replace(/[œŒ]/g, (c) => (c === "œ" ? "oe" : "OE"))
    .replace(/[æÆ]/g, (c) => (c === "æ" ? "ae" : "AE"))
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** Identifiant de connexion : minuscules, sans accents, lettres et chiffres seulement. */
export function normalizeId(text) {
  return stripAccents(text).toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Mot de passe tel qu'utilisé pour la dérivation de clé. Tolérant aux
 * majuscules automatiques des téléphones et aux espaces à la place des tirets.
 */
export function normalizePassword(text) {
  return stripAccents(text)
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Prénom affiché : espaces superflus retirés. */
export function cleanName(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Vérifie un prénom à ajouter. Renvoie un message d'erreur, ou "" si tout va bien.
 * `existing` : liste des prénoms déjà présents.
 */
export function checkNewName(name, existing) {
  const clean = cleanName(name);
  if (!clean) return "Saisissez un prénom.";
  if (clean.length > CONFIG.maxNameLength) {
    return `Prénom trop long (${CONFIG.maxNameLength} caractères maximum).`;
  }
  // eslint-disable-next-line no-control-regex
  if (/[;\u0000-\u001f\u007f]/.test(clean)) return "Ce prénom contient un caractère non autorisé.";
  const id = normalizeId(clean);
  if (!id) return "Le prénom doit contenir au moins une lettre ou un chiffre.";
  if (existing.some((n) => normalizeId(n) === id)) {
    return `« ${clean} » est déjà dans la liste (identifiant « ${id} »).`;
  }
  if (existing.length >= CONFIG.maxParticipants) {
    return `${CONFIG.maxParticipants} participants maximum.`;
  }
  return "";
}

/** Vérifie une liste complète avant tirage. Renvoie un message d'erreur ou "". */
export function checkList(names) {
  if (!Array.isArray(names) || names.length < CONFIG.minParticipants) {
    return `Il faut au moins ${CONFIG.minParticipants} participants.`;
  }
  const seen = [];
  for (const n of names) {
    const err = checkNewName(n, seen);
    if (err) return err;
    seen.push(cleanName(n));
  }
  return "";
}

// ---------------------------------------------------------------------------
// Hasard (crypto.getRandomValues uniquement)
// ---------------------------------------------------------------------------

/** Entier uniforme dans [0, n), sans biais de modulo. */
export function randomInt(n) {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError("randomInt");
  const limit = Math.floor(2 ** 32 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

/** Mélange de Fisher-Yates (copie). */
export function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Dérangement uniforme : permutation p de [0..n-1] telle que p[i] !== i.
 * La personne i offre à la personne p[i] ; chacun offre et reçoit une fois.
 * Méthode par rejet : on mélange jusqu'à n'avoir aucun point fixe
 * (environ e ≈ 2,7 essais en moyenne).
 */
export function derangement(n) {
  if (!Number.isInteger(n) || n < 2) throw new RangeError("Au moins 2 personnes.");
  const base = Array.from({ length: n }, (_, i) => i);
  for (;;) {
    const p = shuffle(base);
    if (p.every((v, i) => v !== i)) return p;
  }
}

/** Trois mots distincts séparés par des tirets, ex. « sapin-brume-lac ». */
export function generatePassword(words = WORDS) {
  const picked = new Set();
  while (picked.size < 3) picked.add(words[randomInt(words.length)]);
  return [...picked].join("-");
}

// ---------------------------------------------------------------------------
// Base64
// ---------------------------------------------------------------------------

export function toBase64(bytes) {
  let s = "";
  const u = new Uint8Array(bytes);
  for (let i = 0; i < u.length; i += 0x8000) {
    s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(String(b64));
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

/** Texte Unicode → base64 (pour l'API GitHub Contents). */
export function textToBase64(text) {
  return toBase64(enc.encode(text));
}

// ---------------------------------------------------------------------------
// Chiffrement : PBKDF2-SHA256 → AES-GCM 256
// ---------------------------------------------------------------------------

function aadFor(id) {
  // Lie chaque résultat à son identifiant : impossible d'échanger deux entrées.
  return enc.encode(`${DATA_FORMAT}/v${DATA_VERSION}/${id}`);
}

export async function deriveKey(password, salt, iterations = CONFIG.pbkdf2Iterations) {
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(normalizePassword(password)),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Chiffre des octets pour un identifiant donné. Sel et IV fournis par l'appelant. */
export async function encryptBytes(id, bytes, password, salt, iv, iterations) {
  const key = await deriveKey(password, salt, iterations);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aadFor(id), tagLength: 128 },
    key,
    bytes,
  );
  return { salt: toBase64(salt), iv: toBase64(iv), ct: toBase64(ct) };
}

/**
 * Déchiffre l'entrée d'un participant. Lève une erreur si le mot de passe est
 * faux (l'authentification AES-GCM échoue) ou si l'entrée est abîmée.
 */
export async function decryptEntry(id, entry, password, iterations = CONFIG.pbkdf2Iterations) {
  const key = await deriveKey(password, fromBase64(entry.salt), iterations);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(entry.iv), additionalData: aadFor(id), tagLength: 128 },
    key,
    fromBase64(entry.ct),
  );
  const obj = JSON.parse(dec.decode(plain));
  if (!obj || typeof obj.receiver !== "string" || typeof obj.giver !== "string") {
    throw new Error("Contenu inattendu");
  }
  return { giver: obj.giver, receiver: obj.receiver };
}

/**
 * Tentative de connexion. Renvoie { giver, receiver } ou null.
 * Un identifiant inconnu coûte le même calcul qu'un mot de passe faux,
 * et produit exactement le même résultat (null).
 */
export async function tryLogin(data, rawId, password) {
  const id = normalizeId(rawId);
  const iterations = dataIterations(data);
  const entry = data && data.entries && Object.prototype.hasOwnProperty.call(data.entries, id)
    ? data.entries[id]
    : null;
  try {
    if (!entry) {
      await deriveKey(password, crypto.getRandomValues(new Uint8Array(CONFIG.saltBytes)), iterations);
      return null;
    }
    return await decryptEntry(id, entry, password, iterations);
  } catch {
    return null;
  }
}

function dataIterations(data) {
  const it = data && data.kdf && data.kdf.iterations;
  return Number.isInteger(it) && it >= CONFIG.pbkdf2Iterations ? it : CONFIG.pbkdf2Iterations;
}

/** Contrôle de forme du fichier de données publié. */
export function isValidData(data) {
  if (!data || data.format !== DATA_FORMAT || data.version !== DATA_VERSION) return false;
  if (!Array.isArray(data.participants) || !data.entries || typeof data.entries !== "object") return false;
  return data.participants.every(
    (p) => p && typeof p.name === "string" && typeof p.id === "string" &&
      p.id === normalizeId(p.name) && data.entries[p.id] &&
      typeof data.entries[p.id].salt === "string" &&
      typeof data.entries[p.id].iv === "string" &&
      typeof data.entries[p.id].ct === "string",
  );
}

// ---------------------------------------------------------------------------
// Tirage complet
// ---------------------------------------------------------------------------

/**
 * Effectue un tirage complet et chiffre chaque résultat avec le mot de passe
 * de son destinataire. Les affectations n'existent qu'à l'intérieur de cette
 * fonction : elles ne sont ni renvoyées, ni affichées, ni journalisées.
 *
 * @param {string[]} names             Prénoms des participants.
 * @param {Map<string,string>} [kept]  Mots de passe repris (identifiant → mot de passe).
 * @param {object} [opts]              { onProgress(done,total), iterations, siteUrl, now }
 * @returns {Promise<{data, json, credentialsText, keptCount, newCount}>}
 */
export async function buildDraw(names, kept = new Map(), opts = {}) {
  const listError = checkList(names);
  if (listError) throw new Error(listError);
  const iterations = opts.iterations ?? CONFIG.pbkdf2Iterations;
  const now = opts.now ?? new Date();

  const people = names.map((n) => {
    const name = cleanName(n);
    return { name, id: normalizeId(name) };
  });

  // Mots de passe : repris si importés, sinon nouveaux (et distincts entre eux).
  const used = new Set();
  let keptCount = 0;
  const passwords = people.map((p) => {
    const old = kept.get(p.id);
    if (old) {
      keptCount++;
      used.add(old);
      return old;
    }
    return null;
  });
  for (let i = 0; i < passwords.length; i++) {
    if (passwords[i]) continue;
    let pw;
    do pw = generatePassword(); while (used.has(pw));
    used.add(pw);
    passwords[i] = pw;
  }

  // Tirage et préparation des textes clairs, complétés à une longueur commune
  // pour que la taille des chiffrés ne trahisse pas la longueur des prénoms.
  const perm = derangement(people.length);
  const plains = people.map((p, i) =>
    enc.encode(JSON.stringify({ v: DATA_VERSION, giver: p.name, receiver: people[perm[i]].name })),
  );
  const maxLen = Math.max(...plains.map((b) => b.length));
  const padTo = Math.max(128, Math.ceil(maxLen / 64) * 64);

  // Sels et IV aléatoires, garantis uniques.
  const seen = new Set();
  const fresh = (size) => {
    for (;;) {
      const b = crypto.getRandomValues(new Uint8Array(size));
      const k = toBase64(b);
      if (!seen.has(k)) {
        seen.add(k);
        return b;
      }
    }
  };

  const entries = {};
  for (let i = 0; i < people.length; i++) {
    const padded = new Uint8Array(padTo).fill(0x20); // espaces : JSON valide
    padded.set(plains[i]);
    plains[i].fill(0);
    entries[people[i].id] = await encryptBytes(
      people[i].id, padded, passwords[i], fresh(CONFIG.saltBytes), fresh(CONFIG.ivBytes), iterations,
    );
    padded.fill(0);
    if (opts.onProgress) opts.onProgress(i + 1, people.length);
  }
  perm.fill(-1);

  const data = {
    format: DATA_FORMAT,
    version: DATA_VERSION,
    createdAt: now.toISOString(),
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations },
    cipher: { name: "AES-GCM", length: 256 },
    participants: people.map((p) => ({ name: p.name, id: p.id })),
    entries,
  };

  const credentialsText = formatCredentials(
    people.map((p, i) => ({ name: p.name, id: p.id, password: passwords[i] })),
    { siteUrl: opts.siteUrl, now },
  );

  return {
    data,
    json: JSON.stringify(data, null, 2) + "\n",
    credentialsText,
    keptCount,
    newCount: people.length - keptCount,
  };
}

// ---------------------------------------------------------------------------
// identifiants.txt
// ---------------------------------------------------------------------------

const HEADER_ROW = "Prénom ; Identifiant ; Mot de passe";

export function formatCredentials(rows, { siteUrl, now = new Date() } = {}) {
  const when = now.toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });
  const lines = [
    "TIRAGE D'HIVER — IDENTIFIANTS DE CONNEXION",
    `Généré le ${when}`,
  ];
  if (siteUrl) lines.push(`Site : ${siteUrl}`);
  lines.push(
    "",
    "CONFIDENTIEL : ne publiez jamais ce fichier et ne l'ajoutez pas au dépôt.",
    "Gardez-le précieusement : il permet de conserver les mots de passe au prochain tirage.",
    "Envoyez à chaque personne uniquement SA ligne.",
    "",
    HEADER_ROW,
    ...rows.map((r) => `${r.name} ; ${r.id} ; ${r.password}`),
    "",
  );
  return "﻿" + lines.join("\r\n");
}

/**
 * Lit un ancien identifiants.txt.
 * @returns {{ passwords: Map<string,string>, names: Map<string,string>, ignored: number }}
 */
export function parseCredentials(text) {
  const passwords = new Map();
  const names = new Map();
  let ignored = 0;
  const lines = String(text).replace(/^﻿/, "").split(/\r?\n/);
  for (const line of lines) {
    if (!line.includes(";")) continue;
    const parts = line.split(";").map((s) => s.trim());
    if (parts.length !== 3) {
      ignored++;
      continue;
    }
    const [name, rawId, rawPw] = parts;
    const id = normalizeId(rawId) || normalizeId(name);
    const pw = normalizePassword(rawPw);
    if (id === "identifiant" && pw === "mot-de-passe") continue; // ligne d'en-tête
    if (!id || !/^[a-z0-9-]{6,}$/.test(pw)) {
      ignored++;
      continue;
    }
    passwords.set(id, pw);
    names.set(id, cleanName(name) || id);
  }
  return { passwords, names, ignored };
}
