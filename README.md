# Tirage d'hiver

Site de tirage au sort de cadeaux pour la famille, hébergé sur GitHub Pages.
HTML, CSS et JavaScript, sans backend ni dépendance.

- `index.html` : chaque participant se connecte et découvre à qui offrir un cadeau.
- `admin.html` : gestion des participants, tirage, chiffrement et publication.
- `data/tirage.json` : seul fichier de données, entièrement chiffré. Il est créé au premier tirage.

Chaque résultat est chiffré dans le navigateur avec le mot de passe de son destinataire
(PBKDF2-SHA256 avec 600 000 itérations, puis AES-GCM). Aucun mot de passe ni aucun résultat
n'apparaît en clair dans le dépôt.

## 1. Activer GitHub Pages

1. Fusionnez ce travail dans la branche `main`.
2. Sur GitHub, ouvrez **Settings → Pages**.
3. Dans **Source**, choisissez **Deploy from a branch**, puis la branche `main` et le dossier `/ (root)`.
4. Enregistrez. Après une ou deux minutes, le site est en ligne à l'adresse
   `https://<compte>.github.io/<dépôt>/`.

## 2. Créer le token GitHub

Il faut un token pour publier un tirage. Il n'est jamais enregistré : vous le collez à chaque publication.

1. Ouvrez **Settings** (de votre compte) → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Expiration** : choisissez une date proche, par exemple 30 jours.
3. **Repository access** : **Only select repositories**, puis cochez ce seul dépôt.
4. **Permissions → Repository permissions → Contents** : **Read and write**.
   Ne cochez rien d'autre.
5. Générez le token et copiez-le dans un gestionnaire de mots de passe.

## 3. Faire le premier tirage

1. Ouvrez `https://<compte>.github.io/<dépôt>/admin.html`.
2. Vérifiez la liste des participants. Vous pouvez en ajouter ou en retirer (3 au minimum).
3. Cliquez sur **Réinitialiser le tirage**, puis confirmez.
4. Cliquez sur **Télécharger identifiants.txt** et gardez ce fichier en lieu sûr.
   C'est la seule copie des mots de passe. Ne l'ajoutez jamais au dépôt (il est déjà dans le `.gitignore`).
5. Collez le token, puis cliquez sur **Publier le tirage**.
   La mise en ligne peut prendre quelques minutes.
6. Envoyez à chaque personne uniquement sa ligne du fichier (identifiant et mot de passe).

Par la suite, Nathan voit un bouton **Administration** une fois connecté.

## Refaire un tirage

Si vous modifiez la liste, il faut refaire un tirage complet. Pour que chacun garde son mot de passe,
importez l'ancien `identifiants.txt` à l'étape 2 de l'administration. Seuls les nouveaux participants
en recevront un nouveau. Sans import, tous les mots de passe sont régénérés.

## Tests

Avec Node.js 20 ou plus récent, ces tests vérifient le tirage et le chiffrement avec des données factices :

```bash
node --test tests/core.test.mjs
```
