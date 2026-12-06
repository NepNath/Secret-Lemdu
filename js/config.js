// Réglages du site. Rien de secret ici : aucun mot de passe, aucun token.
export const CONFIG = Object.freeze({
  siteTitle: "Tirage d'hiver",

  // Fichier de données chiffrées, publié par la page d'administration.
  dataPath: "data/tirage.json",

  // Identifiant qui voit le bouton « Administration » une fois connecté.
  // (Simple raccourci : admin.html reste protégée par le token GitHub.)
  adminId: "nathan",

  // Participants proposés tant qu'aucun tirage n'a été publié.
  defaultParticipants: ["Stephane", "Laurence", "Matthieu", "Ayrine", "Clément", "Anna", "Nathan"],

  minParticipants: 3,
  maxParticipants: 60,
  maxNameLength: 40,

  // Dépôt GitHub de secours si l'adresse du site ne permet pas de le deviner.
  repoOwner: "NepNath",
  repoName: "Secret-Lemdu",

  // Paramètres cryptographiques (Web Crypto).
  pbkdf2Iterations: 600000,
  saltBytes: 16,
  ivBytes: 12,
});
