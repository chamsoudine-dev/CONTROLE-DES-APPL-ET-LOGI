# Control Center — installation et premiers pas

Merci pour votre achat. Comptez 10 minutes. Aucune ligne de commande n'est nécessaire.

## Ce que vous avez reçu

- **Une clé de licence** : un long texte qui commence par `v4.public.`. Gardez-la précieusement.
- **Le lien de téléchargement** des installateurs (page « Releases »).

## 1. Installer

| Système | Fichier à télécharger |
|---|---|
| Windows 10/11 | `Control.Center_X.Y.Z_x64-setup.exe` |
| macOS (Intel et Apple Silicon) | `Control.Center_X.Y.Z_universal.dmg` |
| Linux | `.AppImage` (toutes distributions) ou `.deb` (Ubuntu, Debian) |
| Android | `.apk` |

Ouvrez le fichier et suivez l'installation habituelle.

## 2. Activer

Au premier lancement, collez votre **clé de licence** puis cliquez sur **Activer**. La vérification
se fait sur votre ordinateur, sans connexion.

## 3. Créer votre coffre

Choisissez un nom et une **phrase secrète** (4 à 6 mots). Elle chiffre toutes vos données :
notez-la en lieu sûr, elle ne peut pas être récupérée.

## 4. Connecter vos services

L'assistant vous guide. Il vous suffit de créer des jetons sur chaque site et de les coller :

| Service | Où créer le jeton | Permissions conseillées |
|---|---|---|
| **GitHub** (obligatoire) | github.com/settings/personal-access-tokens/new | Tous vos dépôts ; Actions, Administration, Contents : lecture/écriture ; Pull requests : lecture |
| **Vercel** | vercel.com/account/tokens | Portée : l'équipe du projet, avec une expiration. Puis « Trouver mes projets » |
| **Supabase** | supabase.com/dashboard/account/tokens | Jeton d'accès du compte |
| **Netlify, Cloudflare, Firebase, Cloudinary** | Voir l'aide affichée dans le formulaire de chaque service | Lecture, plus écriture si vous voulez agir depuis l'application |

Vos jetons restent **chiffrés sur votre appareil** : ni le vendeur ni personne d'autre n'y a accès.

## 5. Utiliser

- **Tableau de bord** : santé de vos applications, alertes, derniers déploiements.
- **Fiche d'une application** : dépôt GitHub (workflows, exécutions, releases, fichiers),
  hébergeur, base de données, clés et variables d'environnement, droits.
- **Mises à jour** : proposées automatiquement dans l'application (Paramètres → Mises à jour).

## Questions fréquentes

- **Windows affiche « Windows a protégé votre ordinateur »** : cliquez sur *Informations
  complémentaires* puis *Exécuter quand même* (avertissement normal pour un logiciel récent).
- **Changer d'ordinateur** : sur l'ancien, Paramètres → Mises à jour → *Retirer la licence de cet
  ordinateur*, puis activez la même clé sur le nouveau. Exportez d'abord vos données
  (Environnements & Clés → Export `.ccvault`).
- **« Cette licence a expiré »** (abonnement) : renouvelez auprès du vendeur, puis collez la
  nouvelle clé.
- **Clé perdue** : écrivez au support avec votre reçu d'achat.
