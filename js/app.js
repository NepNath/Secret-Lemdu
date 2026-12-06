// Parcours participant : connexion, révélation, règles, déconnexion.
import { CONFIG } from "./config.js";
import { isValidData, normalizeId, tryLogin } from "./core.js";

const $ = (id) => document.getElementById(id);

const els = {
  ecranConnexion: $("ecran-connexion"),
  ecranResultat: $("ecran-resultat"),
  form: $("form-connexion"),
  identifiant: $("identifiant"),
  motdepasse: $("motdepasse"),
  voirMdp: $("voir-mdp"),
  bouton: $("bouton-connexion"),
  erreur: $("erreur-connexion"),
  info: $("info-donnees"),
  prenomConnecte: $("prenom-connecte"),
  revelation: $("revelation"),
  destinataire: $("prenom-destinataire"),
  attente: $("attente-revelation"),
  lienAdmin: $("lien-admin"),
  deconnexion: $("bouton-deconnexion"),
};

const ERREUR_CONNEXION = "Identifiant ou mot de passe incorrect.";
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

let data = null;
let etatDonnees = "chargement"; // chargement | ok | absent | erreur
let minuteurs = [];

function montrer(el, texte) {
  el.textContent = texte;
  el.hidden = false;
}

function cacher(el) {
  el.textContent = "";
  el.hidden = true;
}

async function chargerDonnees() {
  try {
    const rep = await fetch(`${CONFIG.dataPath}?v=${Date.now()}`, { cache: "no-store" });
    if (rep.status === 404) {
      etatDonnees = "absent";
      montrer(els.info, "Le tirage n'a pas encore été publié. Revenez un peu plus tard !");
      return;
    }
    if (!rep.ok) throw new Error(String(rep.status));
    const json = await rep.json();
    if (!isValidData(json)) throw new Error("format");
    data = json;
    etatDonnees = "ok";
    cacher(els.info);
  } catch {
    etatDonnees = "erreur";
    montrer(els.info, "Impossible de charger le tirage. Vérifiez votre connexion puis rechargez la page.");
  }
}

const chargement = chargerDonnees();

els.voirMdp.addEventListener("click", () => {
  const visible = els.motdepasse.type === "password";
  els.motdepasse.type = visible ? "text" : "password";
  els.voirMdp.textContent = visible ? "Masquer" : "Afficher";
  els.voirMdp.setAttribute("aria-pressed", String(visible));
});

els.form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  cacher(els.erreur);

  const id = els.identifiant.value;
  const mdp = els.motdepasse.value;
  if (!normalizeId(id) || !mdp.trim()) {
    montrer(els.erreur, "Saisissez votre identifiant et votre mot de passe.");
    return;
  }

  els.bouton.disabled = true;
  els.bouton.textContent = "Vérification…";
  try {
    await chargement;
    if (etatDonnees !== "ok") {
      // Message répété près du bouton : sinon le clic semble sans effet.
      montrer(els.erreur, els.info.textContent);
      return;
    }
    const resultat = await tryLogin(data, id, mdp);
    if (!resultat) {
      montrer(els.erreur, ERREUR_CONNEXION);
      els.motdepasse.value = "";
      els.motdepasse.focus();
      return;
    }
    afficherResultat(normalizeId(id), resultat);
  } finally {
    els.bouton.disabled = false;
    els.bouton.textContent = "Se connecter";
  }
});

function afficherResultat(id, { giver, receiver }) {
  els.motdepasse.value = "";
  els.motdepasse.type = "password";
  els.voirMdp.textContent = "Afficher";
  els.voirMdp.setAttribute("aria-pressed", "false");

  els.prenomConnecte.textContent = giver;
  els.destinataire.textContent = receiver;
  els.lienAdmin.hidden = id !== CONFIG.adminId;

  els.ecranConnexion.hidden = true;
  els.ecranResultat.hidden = false;
  els.ecranResultat.querySelector("h2").focus();
  window.scrollTo({ top: 0 });

  lancerRevelation();
}

function lancerRevelation() {
  arreterMinuteurs();
  const r = els.revelation;
  r.classList.remove("revelation--en-cours", "revelation--revelee");

  if (reduceMotion.matches) {
    r.classList.add("revelation--revelee");
    els.attente.hidden = true;
    return;
  }
  els.attente.hidden = false;
  // Laisse le navigateur peindre l'état initial avant d'animer.
  requestAnimationFrame(() => {
    r.classList.add("revelation--en-cours");
    minuteurs.push(setTimeout(() => {
      r.classList.add("revelation--revelee");
      els.attente.hidden = true;
    }, 2200));
  });
}

function arreterMinuteurs() {
  minuteurs.forEach(clearTimeout);
  minuteurs = [];
}

els.deconnexion.addEventListener("click", () => {
  arreterMinuteurs();
  els.prenomConnecte.textContent = "";
  els.destinataire.textContent = "";
  els.revelation.classList.remove("revelation--en-cours", "revelation--revelee");
  els.lienAdmin.hidden = true;
  els.identifiant.value = "";
  els.motdepasse.value = "";
  cacher(els.erreur);
  els.ecranResultat.hidden = true;
  els.ecranConnexion.hidden = false;
  els.identifiant.focus();
});
