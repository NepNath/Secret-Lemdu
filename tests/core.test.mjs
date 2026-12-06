// Tests du tirage et du chiffrement, avec des données factices.
// Lancement : node --test tests/
// Aucun tirage réel n'est produit ni publié ; rien n'est écrit sur le disque.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeId, normalizePassword, checkNewName, checkList, randomInt, derangement,
  generatePassword, buildDraw, tryLogin, isValidData, parseCredentials, formatCredentials,
} from "../js/core.js";
import { WORDS } from "../js/words.js";
import { CONFIG } from "../js/config.js";

const FAKE = ["Alpha", "Bérénice", "Céleste", "Dorian", "Élodie", "Fanny", "Gaël"];

test("identifiants insensibles à la casse et aux accents", () => {
  assert.equal(normalizeId("Clément"), "clement");
  assert.equal(normalizeId("  CLÉMENT "), "clement");
  assert.equal(normalizeId("Stéphane"), "stephane");
  assert.equal(normalizeId("Anne-Sophie"), "annesophie");
  assert.equal(normalizeId("Zoë"), "zoe");
  assert.equal(normalizeId("Cœur"), "coeur");
});

test("mots de passe : tolérance majuscules et espaces", () => {
  assert.equal(normalizePassword(" Sapin-Brume-Lac "), "sapin-brume-lac");
  assert.equal(normalizePassword("sapin brume  lac"), "sapin-brume-lac");
});

test("liste : doublons et minimum", () => {
  assert.notEqual(checkNewName("clement", ["Clément"]), "");
  assert.notEqual(checkNewName("   ", []), "");
  assert.notEqual(checkNewName("a;b", []), "");
  assert.equal(checkNewName("Anna", ["Clément"]), "");
  assert.notEqual(checkList(["A", "B"]), "");
  assert.equal(checkList(["A", "B", "C"]), "");
  assert.notEqual(checkList(["A", "B", "a"]), "");
});

test("liste de mots : au moins 500 mots simples sans accents", () => {
  assert.ok(WORDS.length >= 500);
  assert.equal(new Set(WORDS).size, WORDS.length);
  assert.ok(WORDS.every((w) => /^[a-z]+$/.test(w)));
});

test("mot de passe : trois mots distincts de la liste", () => {
  for (let i = 0; i < 500; i++) {
    const pw = generatePassword();
    const parts = pw.split("-");
    assert.equal(parts.length, 3);
    assert.equal(new Set(parts).size, 3);
    assert.ok(parts.every((w) => WORDS.includes(w)));
  }
});

test("randomInt reste dans les bornes", () => {
  for (let i = 0; i < 2000; i++) {
    const v = randomInt(7);
    assert.ok(Number.isInteger(v) && v >= 0 && v < 7);
  }
});

test("dérangement : personne ne se tire soi-même, chacun offre et reçoit une fois", () => {
  for (let n = 2; n <= 12; n++) {
    for (let k = 0; k < 500; k++) {
      const p = derangement(n);
      assert.equal(p.length, n);
      assert.equal(new Set(p).size, n);
      p.forEach((v, i) => assert.notEqual(v, i));
    }
  }
});

test("dérangement : répartition uniforme (n = 4, 9 dérangements possibles)", () => {
  const counts = new Map();
  const runs = 45000;
  for (let i = 0; i < runs; i++) {
    const key = derangement(4).join("");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  assert.equal(counts.size, 9);
  for (const c of counts.values()) {
    assert.ok(Math.abs(c - runs / 9) < runs / 9 * 0.1, `écart trop grand : ${c}`);
  }
});

test("tirage chiffré complet (600 000 itérations) : connexion et refus", async () => {
  const draw = await buildDraw(FAKE, new Map(), { siteUrl: "https://exemple.invalid/" });
  const { data, json, credentialsText } = draw;
  assert.ok(isValidData(JSON.parse(json)));
  assert.equal(data.kdf.iterations, 600000);
  assert.equal(draw.newCount, FAKE.length);

  const creds = parseCredentials(credentialsText).passwords;
  assert.equal(creds.size, FAKE.length);

  // Aucun mot de passe dans les données publiées.
  for (const pw of creds.values()) {
    assert.ok(!json.includes(pw));
    for (const w of pw.split("-")) assert.ok(!json.includes(`"${w}"`));
  }

  // Sels et IV uniques, chiffrés de même longueur.
  const entries = Object.values(data.entries);
  assert.equal(new Set(entries.map((e) => e.salt)).size, entries.length);
  assert.equal(new Set(entries.map((e) => e.iv)).size, entries.length);
  assert.equal(new Set(entries.map((e) => e.ct.length)).size, 1);
  assert.equal(Buffer.from(entries[0].salt, "base64").length, CONFIG.saltBytes);
  assert.equal(Buffer.from(entries[0].iv, "base64").length, CONFIG.ivBytes);

  // Chacun se connecte (identifiant en majuscules/accents, mot de passe en majuscules).
  const receivers = [];
  for (const name of FAKE) {
    const id = normalizeId(name);
    const res = await tryLogin(data, name.toUpperCase(), creds.get(id).toUpperCase());
    assert.ok(res, `connexion impossible pour ${id}`);
    assert.equal(res.giver, name);
    assert.notEqual(res.receiver, name);
    receivers.push(res.receiver);
  }
  assert.deepEqual([...receivers].sort(), [...FAKE].sort());

  // Refus identiques : mauvais mot de passe, identifiant inconnu, mot de passe d'un autre.
  const ids = FAKE.map(normalizeId);
  assert.equal(await tryLogin(data, ids[0], "faux-mot-passe"), null);
  assert.equal(await tryLogin(data, "inconnu", creds.get(ids[0])), null);
  assert.equal(await tryLogin(data, ids[0], creds.get(ids[1])), null);
  assert.equal(await tryLogin(data, "__proto__", "x"), null);

  // Échanger deux entrées ne fonctionne pas (donnée associée = identifiant).
  const swapped = structuredClone(data);
  swapped.entries[ids[0]] = data.entries[ids[1]];
  assert.equal(await tryLogin(swapped, ids[0], creds.get(ids[1])), null);
});

test("import d'identifiants.txt : seuls les nouveaux reçoivent un mot de passe", async () => {
  const iterations = CONFIG.pbkdf2Iterations;
  const first = await buildDraw(FAKE.slice(0, 5), new Map(), { iterations });
  const old = parseCredentials(first.credentialsText);
  assert.equal(old.ignored, 0);

  // Retrait de la 1re personne, ajout de deux nouvelles.
  const list = [...FAKE.slice(1, 5), "Hugo", "Inès"];
  const second = await buildDraw(list, old.passwords, { iterations });
  assert.equal(second.keptCount, 4);
  assert.equal(second.newCount, 2);
  const now = parseCredentials(second.credentialsText).passwords;
  for (const name of FAKE.slice(1, 5)) {
    const id = normalizeId(name);
    assert.equal(now.get(id), old.passwords.get(id));
    assert.ok(await tryLogin(second.data, id, now.get(id)));
  }
  assert.ok(!now.has(normalizeId(FAKE[0])));
  assert.ok(now.get("hugo") && now.get("ines"));
  // Les anciens chiffrés ne sont pas réutilisés : nouveaux sels.
  const id1 = normalizeId(FAKE[1]);
  assert.notEqual(second.data.entries[id1].salt, first.data.entries[id1].salt);
});

test("lecture d'identifiants.txt tolérante", () => {
  const text = formatCredentials([{ name: "Zoé", id: "zoe", password: "lac-neige-pin" }]);
  const r = parseCredentials(text + "ligne;invalide\nAutre ; autre ; x\n");
  assert.equal(r.passwords.get("zoe"), "lac-neige-pin");
  assert.equal(r.names.get("zoe"), "Zoé");
  assert.equal(r.passwords.size, 1);
  assert.equal(r.ignored, 2);
});
