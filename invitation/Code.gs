/**
 * Mariage Ella & Emmanuel — Pont entre le Google Sheet des réponses et les pages
 * invitation.html / scanner.html (lecture par ID + pointage), sans serveur.
 *
 * INSTALLATION (une seule fois) :
 *  1. Ouvre le Google Sheet lié à ton formulaire (les réponses).
 *  2. Dans la 1re ligne, AJOUTE ces colonnes (à droite de celles du formulaire) :
 *        ID | Token | Téléphone | Places | Table | Catégorie | Pointé | Heure pointage | Lien invitation | WhatsApp
 *     (« Token » = code du lien sécurisé (ni id ni nom) ; « Téléphone » = n° WhatsApp ;
 *      « WhatsApp » = lien d'envoi généré.)
 *  3. Menu « Extensions » → « Apps Script », colle TOUT ce fichier, enregistre (💾).
 *  4. RECHARGE le Google Sheet (F5). Un menu « 💍 Mariage » apparaît en haut.
 *  5. Menu « 💍 Mariage » → « Diagnostic » : vérifie que la colonne ID est bien détectée.
 *  6. Menu « 💍 Mariage » → « Attribuer les IDs » (autorise l'accès la 1re fois).
 *  7. Menu « 💍 Mariage » → « Générer les liens » (remplit « Lien invitation »).
 *  8. « Déployer » → « Nouveau déploiement » → « Application Web »
 *        Exécuter en tant que : Moi  —  Qui a accès : Tout le monde
 *     Copie l'URL en /exec et transmets-la (elle va dans invitation.html et scanner.html).
 */

// ===== CONFIG =====
// URL du déploiement du DOSSIER invitation/ (projet Vercel séparé). À compléter après déploiement.
var INVITATION_URL = "https://wedding-emmanuel-ella.vercel.app";
var SHEET_NAME = ""; // "" = 1re feuille. Sinon : nom exact de l'onglet des réponses.
var LIST_TOKEN = "ee-2026-staff"; // jeton de l'entrée « liste » (scanner hors-ligne). NE PAS partager aux invités.
var DEFAULT_CC = "229";           // indicatif pays par défaut (Bénin = 229) ajouté aux numéros locaux.
var COL = {          // libellés cherchés (exact d'abord, sinon « contient »), insensible à la casse
  nom: "nom",
  present: "serez-vous",
  id: "id",
  places: "places",
  table: "table",
  categorie: "catég",
  pointe: "pointé",
  heure: "heure pointage",
  lien: "lien invitation",
  telecharger: "télécharger",
  tel: "tél",                      // colonne « Téléphone » (numéro WhatsApp de l'invité)
  wa: "whatsapp",                  // colonne de sortie « WhatsApp » (lien wa.me pré-rempli)
  token: "token"                   // code opaque du lien sécurisé (ni id ni nom visibles)
};

/** Menu dédié dans le Sheet (apparaît après rechargement de la page). */
function onOpen() {
  SpreadsheetApp.getUi().createMenu("💍 Mariage")
    .addItem("Diagnostic", "diagnostic")
    .addSeparator()
    .addItem("Attribuer les IDs", "attribuerIDs")
    .addItem("Générer les tokens", "genererTokens")
    .addItem("Générer les liens", "genererLiens")
    .addItem("Générer les messages WhatsApp", "genererWhatsApp")
    .addToUi();
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return SHEET_NAME ? ss.getSheetByName(SHEET_NAME) : ss.getSheets()[0];
}
function idx_(headers, label) {
  label = String(label).toLowerCase().trim();
  for (var i = 0; i < headers.length; i++)                               // 1) correspondance exacte
    if (String(headers[i]).toLowerCase().trim() === label) return i;
  for (var j = 0; j < headers.length; j++)                               // 2) sinon « contient »
    if (String(headers[j]).toLowerCase().indexOf(label) > -1) return j;
  return -1;
}

/** Affiche la feuille utilisée, les en-têtes, et les colonnes détectées. */
function diagnostic() {
  var sh = getSheet_(), headers = sh.getDataRange().getValues()[0];
  var msg = "Feuille utilisée : « " + sh.getName() + " »\n\nColonnes (ligne 1) :\n";
  for (var i = 0; i < headers.length; i++) msg += "  " + (i + 1) + ". " + headers[i] + "\n";
  msg += "\nDétection :\n";
  ["id", "nom", "tel", "places", "table", "categorie", "pointe", "heure", "lien", "wa"].forEach(function (k) {
    var i = idx_(headers, COL[k]);
    msg += "  • " + k + " → " + (i > -1 ? "col " + (i + 1) + " (« " + headers[i] + " »)" : "⚠️ INTROUVABLE") + "\n";
  });
  SpreadsheetApp.getUi().alert(msg);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  var out;
  try {
    if (p.action === "list") out = listGuests_(p.token);
    else if (p.action === "checkin") out = p.id ? checkin_(p.id) : { ok: false, error: "missing id" };
    else if (p.t) out = readByToken_(p.t);          // lien sécurisé (?t=…) : ni id ni nom
    else if (p.id) out = readGuest_(p.id);          // anciens liens (?id=…) : toujours pris en charge
    else out = { ok: false, error: "missing id" };
  } catch (err) { out = { ok: false, error: String(err) }; }
  var json = JSON.stringify(out);
  if (p.callback)
    return ContentService.createTextOutput(p.callback + "(" + json + ")")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/** Liste de tous les invités (pour le scanner hors-ligne). Protégée par jeton. */
function listGuests_(token) {
  if (String(token) !== LIST_TOKEN) return { ok: false, error: "unauthorized" };
  var sh = getSheet_(), data = sh.getDataRange().getValues(), h = data[0];
  var iId = idx_(h, COL.id), iNom = idx_(h, COL.nom), iPl = idx_(h, COL.places),
      iTab = idx_(h, COL.table), iCat = idx_(h, COL.categorie), iPr = idx_(h, COL.present), iPt = idx_(h, COL.pointe),
      iTel = idx_(h, COL.tel), iLien = idx_(h, COL.lien);
  var list = [];
  for (var r = 1; r < data.length; r++) {
    var id = iId > -1 ? String(data[r][iId]).trim() : "";
    if (!id) continue;
    var nom = iNom > -1 ? data[r][iNom] : "";
    var tel = iTel > -1 ? String(data[r][iTel]).trim() : "";
    var lien = iLien > -1 ? String(data[r][iLien]).trim() : "";
    list.push({
      id: id, nom: nom, places: iPl > -1 ? data[r][iPl] : "",
      table: iTab > -1 ? data[r][iTab] : "", categorie: iCat > -1 ? data[r][iCat] : "",
      present: iPr > -1 ? data[r][iPr] : "", pointe: iPt > -1 ? String(data[r][iPt]).trim() !== "" : false,
      tel: tel, lien: lien, wa: waUrl_(nom, tel, lien)
    });
  }
  return { ok: true, count: list.length, guests: list };
}

function findRow_(sh, iId, id) {
  var data = sh.getDataRange().getValues();
  for (var r = 1; r < data.length; r++)
    if (String(data[r][iId]).trim() === String(id).trim())
      return { row: r + 1, values: data[r], headers: data[0] };
  return null;
}
function readGuest_(id) {
  var sh = getSheet_(), headers = sh.getDataRange().getValues()[0];
  var iId = idx_(headers, COL.id);
  if (iId < 0) return { ok: false, error: "no ID column" };
  var f = findRow_(sh, iId, id);
  if (!f) return { ok: false };
  var g = function (l) { var i = idx_(f.headers, l); return i > -1 ? f.values[i] : ""; };
  return { ok: true, id: id, nom: g(COL.nom), places: g(COL.places), table: g(COL.table),
    categorie: g(COL.categorie), present: g(COL.present), pointe: g(COL.pointe) };
}
/** Lecture par token opaque (lien sécurisé). Le token aléatoire EST la preuve :
 *  impossible à deviner ou à trafiquer → aucun nom à comparer. */
function readByToken_(tok) {
  tok = String(tok || "").trim();
  if (!tok) return { ok: false };
  var sh = getSheet_(), data = sh.getDataRange().getValues(), headers = data[0];
  var iTok = idx_(headers, COL.token);
  if (iTok < 0) return { ok: false, error: "no token column" };
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][iTok]).trim() === tok) {
      var g = function (l) { var i = idx_(headers, l); return i > -1 ? data[r][i] : ""; };
      return { ok: true, id: g(COL.id), nom: g(COL.nom), places: g(COL.places), table: g(COL.table),
        categorie: g(COL.categorie), present: g(COL.present), pointe: g(COL.pointe) };
    }
  }
  return { ok: false };
}
function checkin_(id) {
  var sh = getSheet_(), headers = sh.getDataRange().getValues()[0];
  var iId = idx_(headers, COL.id);
  var f = findRow_(sh, iId, id);
  if (!f) return { ok: false };
  var g = function (l) { var i = idx_(f.headers, l); return i > -1 ? f.values[i] : ""; };
  var iP = idx_(f.headers, COL.pointe), iH = idx_(f.headers, COL.heure);
  var already = iP > -1 && String(f.values[iP]).trim() !== "";
  if (iP > -1 && !already) {
    sh.getRange(f.row, iP + 1).setValue("Oui");
    if (iH > -1) sh.getRange(f.row, iH + 1).setValue(new Date());
  }
  return { ok: true, id: id, nom: g(COL.nom), table: g(COL.table),
    categorie: g(COL.categorie), places: g(COL.places), already: already };
}

/** Attribue un ID (INV-001…) aux lignes qui n'en ont pas. */
function attribuerIDs() {
  var sh = getSheet_(), data = sh.getDataRange().getValues(), headers = data[0];
  var iId = idx_(headers, COL.id);
  if (iId < 0) { SpreadsheetApp.getUi().alert("⚠️ Colonne « ID » introuvable.\nAjoute-la dans la 1re ligne, puis relance.\n(Utilise « Diagnostic » pour voir les colonnes détectées.)"); return; }
  var n = 0;
  for (var r = 1; r < data.length; r++)
    if (String(data[r][iId]).trim() === "") {
      sh.getRange(r + 1, iId + 1).setValue("INV-" + ("000" + r).slice(-3)); n++;
    }
  SpreadsheetApp.getUi().alert(n + " identifiant(s) attribué(s) dans la colonne « " + headers[iId] + " ».");
}

/** Token aléatoire (12 car.), sans caractères ambigus (ni 0/o, ni 1/l). */
function randToken_() {
  var c = "abcdefghjkmnpqrstuvwxyz23456789", s = "";
  for (var i = 0; i < 12; i++) s += c.charAt(Math.floor(Math.random() * c.length));
  return s;
}

/**
 * Attribue un token opaque aux lignes qui ont un ID mais pas encore de token.
 * Ne touche JAMAIS un token déjà présent (les liens déjà envoyés restent valables).
 */
function genererTokens() {
  var sh = getSheet_(), data = sh.getDataRange().getValues(), headers = data[0];
  var iId = idx_(headers, COL.id), iTok = idx_(headers, COL.token);
  if (iTok < 0) { SpreadsheetApp.getUi().alert("⚠️ Ajoute une colonne « Token » dans la 1re ligne, puis relance."); return; }
  if (iId < 0) { SpreadsheetApp.getUi().alert("⚠️ Colonne « ID » introuvable (lance « Attribuer les IDs » d'abord)."); return; }
  var used = {};
  for (var r = 1; r < data.length; r++) { var t = String(data[r][iTok]).trim(); if (t) used[t] = 1; }
  var n = 0;
  for (var r = 1; r < data.length; r++) {
    if (!String(data[r][iId]).trim()) continue;        // pas d'ID → pas de token
    if (String(data[r][iTok]).trim()) continue;        // token déjà présent → on garde
    var t; do { t = randToken_(); } while (used[t]);
    used[t] = 1;
    sh.getRange(r + 1, iTok + 1).setValue(t); n++;
  }
  SpreadsheetApp.getUi().alert(n + " token(s) généré(s) dans la colonne « " + headers[iTok] + " »." +
    (n ? "\n\nLance ensuite « Générer les liens » pour obtenir les liens sécurisés." : ""));
}

// ===== WHATSAPP =====
/** Préfixe d'appel déduit du titre en tête du nom (même logique que la page invitation). */
function prefixeAppel_(nom) {
  var s = String(nom || "").trim().toLowerCase();
  if (!s) return "Cher(e)(s)";
  s = s.normalize ? s.normalize("NFD").replace(/[̀-ͯ]/g, "") : s;
  if (/^familles\b/.test(s)) return "Chères";
  if (/^famille\b/.test(s)) return "Chère";
  var plural = /\bet\b|&/.test(s);                       // couple / plusieurs personnes
  var masc = /(^|\s)(m\.|mr\b|monsieur\b)/.test(s);
  var fem = /\b(mme|madame|mlle|mademoiselle)\b/.test(s);
  if (plural) {
    if (masc) return "Chers";                            // au moins un homme → masculin pluriel
    if (fem) return "Chères";                            // uniquement féminin
    return "Chers";                                      // groupe mixte / indéterminé
  }
  if (fem) return "Très Chère";
  if (masc) return "Très Cher";
  return "Cher(e)(s)";
}

/**
 * Normalise un numéro pour wa.me (chiffres uniquement, format international sans +).
 * Numéro déjà international (+ ou 00 ou commençant par l'indicatif) : conservé.
 * Sinon on préfixe l'indicatif par défaut (DEFAULT_CC) au numéro local.
 */
function normTel_(tel) {
  var raw = String(tel || "").trim();
  if (!raw) return "";
  var plus = raw.charAt(0) === "+";
  var d = raw.replace(/\D/g, "");           // chiffres uniquement
  if (d.slice(0, 2) === "00") { d = d.slice(2); plus = true; }
  if (plus) return d;                        // déjà international
  if (DEFAULT_CC && d.indexOf(DEFAULT_CC) === 0) return d;
  return DEFAULT_CC + d;                      // préfixe l'indicatif pays
}

/** Message WhatsApp personnalisé (appel + invitation + lien). */
function waMessage_(nom, lien) {
  return [
    prefixeAppel_(nom) + " " + nom + ",",
    "",
    "C'est avec une immense joie que nous vous convions à célébrer notre union, le samedi 26 décembre 2026 à Cotonou.",
    "",
    "Voici votre invitation personnelle (avec votre QR d'accès à présenter à l'entrée) :",
    lien,
    "",
    "Merci de bien vouloir réagir à ce message dès sa réception, afin de nous confirmer qu'il vous est bien parvenu 🙏",
    "",
    "Au plaisir de partager ce grand jour avec vous.",
    "Avec tout notre amour,",
    "Ella Odounharo & Emmanuel Hounkponou"
  ].join("\n");
}

/** Lien wa.me prêt à l'emploi (vide si pas de numéro ou pas de lien). */
function waUrl_(nom, tel, lien) {
  var n = normTel_(tel);
  if (!n || !lien) return "";
  return "https://wa.me/" + n + "?text=" + encodeURIComponent(waMessage_(nom, lien));
}

/**
 * Remplit la colonne « WhatsApp » avec un lien wa.me par invité.
 * Clique le lien dans le Sheet → WhatsApp s'ouvre avec le message + le lien pré-remplis.
 * Prérequis : colonnes « Téléphone », « Lien invitation » (lance « Générer les liens » d'abord)
 * et une colonne « WhatsApp » à remplir.
 */
function genererWhatsApp() {
  var sh = getSheet_(), data = sh.getDataRange().getValues(), headers = data[0];
  var iNom = idx_(headers, COL.nom), iTel = idx_(headers, COL.tel),
      iLien = idx_(headers, COL.lien), iWa = idx_(headers, COL.wa);
  if (iWa < 0) { SpreadsheetApp.getUi().alert("⚠️ Ajoute une colonne « WhatsApp » dans la 1re ligne, puis relance."); return; }
  if (iNom < 0 || iTel < 0 || iLien < 0) {
    SpreadsheetApp.getUi().alert("⚠️ Colonnes requises : « Nom », « Téléphone » et « Lien invitation ».\nLance d'abord « Générer les liens » (vois « Diagnostic » pour les colonnes détectées).");
    return;
  }
  var n = 0, sansTel = 0, sansLien = 0;
  for (var r = 1; r < data.length; r++) {
    var nom = String(data[r][iNom]).trim(), tel = String(data[r][iTel]).trim(), lien = String(data[r][iLien]).trim();
    if (!nom) continue;
    if (!lien) { sansLien++; continue; }
    if (!tel) { sansTel++; continue; }
    sh.getRange(r + 1, iWa + 1).setValue(waUrl_(nom, tel, lien));
    n++;
  }
  var extra = "";
  if (sansTel) extra += "\n• " + sansTel + " invité(s) sans numéro de téléphone (ignorés).";
  if (sansLien) extra += "\n• " + sansLien + " invité(s) sans lien (lance « Générer les liens »).";
  SpreadsheetApp.getUi().alert(n + " message(s) WhatsApp généré(s) dans la colonne « " + headers[iWa] + " »." + extra +
    "\n\nClique un lien de cette colonne (ou ouvre la page envois.html) pour envoyer.");
}

/**
 * Remplit « Lien invitation » pour chaque invité ayant un ID.
 * Les infos (nom, places, table, catégorie) sont ENCODÉES DANS LE LIEN : la carte
 * s'affiche alors instantanément, SANS appel au serveur — donc fiable partout
 * (réseau faible, navigateur intégré WhatsApp/Messenger…). L'ID reste dans le lien
 * pour le QR de pointage et comme repli de lecture live.
 */
function genererLiens() {
  var sh = getSheet_(), data = sh.getDataRange().getValues(), headers = data[0];
  var iId = idx_(headers, COL.id), iLien = idx_(headers, COL.lien), iDl = idx_(headers, COL.telecharger);
  var iNom = idx_(headers, COL.nom), iTable = idx_(headers, COL.table),
      iPlaces = idx_(headers, COL.places), iCat = idx_(headers, COL.categorie), iTok = idx_(headers, COL.token);
  if (iId < 0 || iLien < 0) { SpreadsheetApp.getUi().alert("⚠️ Colonnes « ID » et « Lien invitation » requises (vois « Diagnostic »)."); return; }
  function add(q, cle, i, r) {
    if (i > -1) { var v = String(data[r][i]).trim(); if (v) q += "&" + cle + "=" + encodeURIComponent(v); }
    return q;
  }
  var n = 0, nTok = 0;
  for (var r = 1; r < data.length; r++) {
    var id = String(data[r][iId]).trim();
    if (!id) continue;
    var tok = iTok > -1 ? String(data[r][iTok]).trim() : "";
    var q;
    if (tok) {
      q = "/?t=" + encodeURIComponent(tok);          // lien sécurisé : ni id ni nom visibles
      nTok++;
    } else {
      q = "/?id=" + encodeURIComponent(id);          // repli : invité sans token
      q = add(q, "nom", iNom, r);
      q = add(q, "places", iPlaces, r);
      q = add(q, "table", iTable, r);
      q = add(q, "cat", iCat, r);
    }
    sh.getRange(r + 1, iLien + 1).setValue(INVITATION_URL + q);
    if (iDl > -1) sh.getRange(r + 1, iDl + 1).setValue(INVITATION_URL + q + "&dl=1");
    n++;
  }
  SpreadsheetApp.getUi().alert(n + " lien(s) généré(s)" + (iDl > -1 ? " (+ liens de téléchargement)" : "") +
    (iTok > -1 ? "\n• " + nTok + " lien(s) sécurisé(s) (token) ; " + (n - nTok) + " sans token (repli id+nom)." :
      "\n⚠️ Pas de colonne « Token » : liens en clair. Ajoute « Token » puis lance « Générer les tokens »."));
}
