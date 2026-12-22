/* ---------- Mailen via Google ----------
 * Mail gaat via het Google-account van dit script (erik-jan@), met als naam "Buitenhuis Recreatietechniek"
 * en info@ als antwoordadres. Klant klikt op Beantwoorden -> komt bij info@.
 * verstuurMail_ in Code.gs gebruikt dit zolang de Microsoft-koppeling (MS_REFRESH) er niet is.
 * Eenmalig: voer mailTest uit in de editor en geef toestemming om mail te versturen.
 */
var MAIL_NAAM = 'Buitenhuis Recreatietechniek';
var MAIL_ANTWOORD = 'info@buitenhuisrecreatietechniek.nl';

function mailGoogle_(aan, onderwerp, html, bijlage) {
  var opt = { to: aan, subject: onderwerp, htmlBody: html, name: MAIL_NAAM, replyTo: MAIL_ANTWOORD };
  if (bijlage) opt.attachments = [bijlage];
  MailApp.sendEmail(opt);
}

/* Eenmalig handmatig: proefmail naar info@ (vraagt de eerste keer om toestemming). */
function mailTest() {
  mailGoogle_(MAIL_ANTWOORD, 'Proefmail Buitenhuis app', '<p>Deze proefmail komt uit de Buitenhuis app. Mailen werkt.</p>');
  console.log('Proefmail verstuurd. Nog ' + MailApp.getRemainingDailyQuota() + ' mails over vandaag.');
}
