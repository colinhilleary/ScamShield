// The adaptive quiz's question pool. Each question belongs to one topic and has a difficulty from 1 (obvious)
// to 3 (subtle). The quiz (services/quiz.js) uses the topics to find what someone is good and bad at, so every
// topic needs both easy and hard questions, and a mix of scams and legitimate situations.
// Editing this list updates the database the next time the server starts (see db.js syncQuizQuestions).

/** The topics, with the advice shown to someone who struggles with that topic. */
export const QUIZ_TOPICS = {
  phishing: {
    label: 'Phishing emails and texts',
    tip: 'Never use a link or phone number from a message that asks you to log in, pay or "verify" something. '
      + "Go to the company's website or app yourself, or call the number on your card or statement. "
      + 'Urgent deadlines and threats to close an account are the biggest warning signs.',
  },
  impostors: {
    label: 'Government and bank impostors',
    tip: 'Government agencies and banks contact you by mail first, and never demand payment by gift card, wire '
      + 'transfer or cryptocurrency, or threaten arrest over the phone. If a caller claims to be one, hang up and '
      + 'call back on a number you look up yourself.',
  },
  family: {
    label: 'Family emergency scams',
    tip: 'Scammers pretend to be a grandchild or relative in trouble and ask you to keep it secret. Before you send '
      + 'anything, hang up and call that person, or another family member, on a number you already know. '
      + 'Agree on a family code word that only you know.',
  },
  malware: {
    label: 'Malware and trojan horses',
    tip: 'A trojan horse is a harmful program disguised as something useful: a "security update", an invoice '
      + 'attachment or a free download. Only install software from the official app store or the maker\'s own '
      + 'website, never open attachments you weren\'t expecting, and never let a caller or pop-up remote into '
      + 'your computer.',
  },
  romance: {
    label: 'Romance and friendship scams',
    tip: 'Be wary of anyone you have only met online who avoids video calls or meeting in person, and who soon '
      + 'needs money for an emergency, a trip or an investment. Never send money to someone you have not met, '
      + 'and talk it over with a friend or family member first.',
  },
  money: {
    label: 'Prizes, investments and shopping',
    tip: 'You can\'t win a contest you didn\'t enter, real prizes never need a fee up front, and "guaranteed" '
      + 'high returns don\'t exist. When buying or selling online, pay through the platform or a credit card, '
      + 'and never accept an overpayment and send back the difference.',
  },
};

// Each question: [topic, difficulty, isScam, scenario, explanation]
export const QUIZ_QUESTIONS = [
  // Phishing emails and texts
  ['phishing', 1, true,
    'An email says: "Your account has been suspended. Click here within 24 hours to verify your password or it '
      + 'will be closed permanently."',
    'Urgency plus a request to enter your password through a link is classic phishing. Go to the company\'s '
      + 'website directly by typing the address yourself.'],
  ['phishing', 1, false,
    'Your pharmacy sends a text: "Your prescription is ready for pickup." You do have a prescription being filled, '
      + 'and the message has no links and asks for nothing.',
    'It matches something you were expecting, contains no links, and asks for no personal information or payment.'],
  ['phishing', 2, true,
    'A text from "USPS" says your package can\'t be delivered because of an incomplete address, and gives a link '
      + 'to update it and pay a $1.99 redelivery fee.',
    'The Postal Service doesn\'t text you links asking for payment. The small fee is a way to get your card '
      + 'number. Track packages on the official website or app instead.'],
  ['phishing', 2, false,
    'You just ordered shoes on a store\'s website. A minute later an email from that store arrives with your order '
      + 'number, the shoes you chose and the total you paid. It doesn\'t ask you to do anything.',
    'It arrived right after something you did, matches your order exactly, and asks for nothing. That is a '
      + 'normal order confirmation.'],
  ['phishing', 3, true,
    'An email that looks exactly like your bank\'s, with the right logo and your first name, says there was a '
      + 'login from a new device. A button says "This wasn\'t me", and the sender\'s address ends in '
      + '"@secure-yourbank-alerts.com".',
    'The sender\'s address isn\'t your bank\'s real domain. Scammers copy logos and use your name to look real. '
      + 'Open your banking app or website yourself to check for alerts.'],

  // Government and bank impostors
  ['impostors', 1, true,
    'You get a phone call: "This is Officer Daniels from the IRS. You owe back taxes and will be arrested today '
      + 'unless you pay immediately with gift cards."',
    'The IRS never demands payment by gift card and doesn\'t threaten immediate arrest by phone. Hang up and, if '
      + 'worried, call the IRS on a number you look up yourself.'],
  ['impostors', 1, false,
    'You call your bank using the number printed on the back of your debit card to ask about a charge you don\'t '
      + 'recognize. They ask you to confirm your identity.',
    'You made the call, using a number you trust. Verifying identity in a call you started is normal. The danger '
      + 'is in unexpected calls asking for the same information.'],
  ['impostors', 2, true,
    'A caller says your Social Security number has been "suspended" because of suspicious activity, and you must '
      + 'confirm the number to reactivate it.',
    'Social Security numbers are never suspended. The call exists to get your number. The real Social Security '
      + 'Administration contacts you by mail.'],
  ['impostors', 2, false,
    'A letter arrives from Medicare with your correct name and address, explaining a change to your coverage. It '
      + 'gives the phone number 1-800-MEDICARE and says to call if you have questions.',
    'Official agencies usually write to you first, and 1-800-MEDICARE is Medicare\'s real number. It asks for no '
      + 'payment or personal details.'],
  ['impostors', 3, true,
    'Your caller ID shows your bank\'s real name and phone number. The caller says your account was hacked and '
      + 'asks you to move your savings into a "safe account" they set up for you today.',
    'Caller ID can be faked to show any name and number. A real bank will never ask you to move money to protect '
      + 'it. Hang up and call the number on your card.'],

  // Family emergency scams
  ['family', 1, true,
    'Your grandson calls, sounding upset: "Grandma, I\'m in jail and need bail money wired right now. Please don\'t '
      + 'tell Mom and Dad."',
    'This is the "grandparent scam". Scammers rely on panic and secrecy. Hang up and call your grandchild or '
      + 'another family member on a number you already know.'],
  ['family', 1, false,
    'Your daughter texts from her usual number: "Running 20 minutes late for lunch, see you soon!"',
    'It comes from a number you know and asks for nothing. Nothing about it needs checking.'],
  ['family', 2, true,
    'A text from an unknown number says: "Hi Mum, I dropped my phone in the bath so this is my new number. Can you '
      + 'help me pay a bill today? I\'ll pay you back."',
    'The "new number" story is a common way to pose as a family member. Call your child on their old number, or '
      + 'ask a question only they would know, before doing anything.'],
  ['family', 2, false,
    'Your son calls from his usual number. He sounds like himself, mentions the family dog by name, and asks if you '
      + 'can pick him up from the airport next week.',
    'He called from his own number, knows family details and isn\'t asking for money or secrecy. That is an '
      + 'ordinary call.'],
  ['family', 3, true,
    'A man says he\'s a lawyer representing your granddaughter after a car accident. He puts on a crying girl who '
      + 'sounds like her, then says a courier will come to your house today to collect cash for her bail.',
    'Scammers can fake voices with AI and pose as lawyers or police. A courier collecting cash is a major red '
      + 'flag. Hang up and call your granddaughter or her parents directly.'],

  // Malware and trojan horses
  ['malware', 1, true,
    'A pop-up on your screen flashes red: "VIRUS DETECTED! Your computer is locked. Call Microsoft Support now at '
      + 'this number." It beeps and won\'t close.',
    'Microsoft never puts phone numbers in warning pop-ups. This is a fake alert to scare you into calling. Close '
      + 'the browser, or restart the computer if it won\'t close.'],
  ['malware', 1, false,
    'You open the settings on your phone and it says a system update from Apple is available. You install it from '
      + 'there.',
    'You went looking for the update yourself, inside the phone\'s own settings. That is the safe way to update.'],
  ['malware', 2, true,
    'An email with the subject "Overdue invoice #4471" has a file attached called Invoice_4471.pdf.exe. You don\'t '
      + 'remember buying anything from the company.',
    'A ".exe" file is a program, not a document. Disguising a program as an invoice is a trojan horse: opening it '
      + 'would install malware. Don\'t open attachments you weren\'t expecting.'],
  ['malware', 2, false,
    'You want a free photo-editing app. You open the official App Store on your phone, check the reviews and '
      + 'install it from there.',
    'Official app stores check apps before listing them, and you chose the app yourself. That is the safe way to '
      + 'get software.'],
  ['malware', 3, true,
    'A website offers a free download of a movie that is still in cinemas. Before it plays, it says you need to '
      + 'install a "video codec update".',
    'This is a trojan horse: the "codec" is malware dressed up as something you need. Free copies of new films '
      + 'are a common bait. Only install software from official sources.'],

  // Romance and friendship scams
  ['romance', 1, true,
    'Someone you met on a dating site two weeks ago says they love you. They\'re working on an oil rig overseas '
      + 'and need $2,000 for a plane ticket to come and meet you.',
    'Quick declarations of love, a job far away and a sudden need for money are the classic signs of a romance '
      + 'scam. Never send money to someone you haven\'t met.'],
  ['romance', 1, false,
    'A friend from your church group, who you see every Sunday, asks if you\'d like to join a weekly walking group.',
    'You know this person in real life and they\'re not asking for money or personal details.'],
  ['romance', 2, true,
    'An online friend you have chatted with for months always has an excuse not to video call: the camera is '
      + 'broken, or the connection is bad. Now they want you to buy them gift cards for a family emergency.',
    'Avoiding video calls hides that they aren\'t who they say. Gift cards are a favorite payment because they '
      + 'can\'t be traced or refunded.'],
  ['romance', 2, false,
    'Someone you met on a dating site suggests a video call before meeting, then proposes coffee at a busy café in '
      + 'your town. They never ask about money.',
    'Willing to video call, meeting in a public place and never asking for money: these are good signs.'],
  ['romance', 3, true,
    'A charming person you met online never asks you for money. Instead they show you how much they\'ve made on a '
      + 'crypto trading site, and help you set up your own account there.',
    'This is a "pig butchering" scam: a romance that leads to a fake investment site. Your "profits" are just '
      + 'numbers on a screen, and the money can never be withdrawn.'],

  // Prizes, investments and shopping
  ['money', 1, true,
    'A message says you\'ve won a $500 gift card in a lottery you never entered. To claim it, you just pay a $25 '
      + '"processing fee".',
    'You can\'t win a contest you didn\'t enter, and real prizes never require you to pay a fee first.'],
  ['money', 1, false,
    'You buy a lamp on a well-known shopping site, pay with your credit card at checkout, and it arrives a week '
      + 'later.',
    'A known site, paying at checkout with a credit card (which has fraud protection): this is ordinary shopping.'],
  ['money', 2, true,
    'A buyer for the bicycle you listed online sends a check for $800 instead of $300, says it was a mistake, and '
      + 'asks you to send the extra $500 back by wire transfer.',
    'This is an overpayment scam. The check will bounce days later, after you\'ve sent your own real money. Never '
      + 'refund an overpayment.'],
  ['money', 2, false,
    'Your bank\'s website offers a savings account with a 4% interest rate. It is protected by federal deposit '
      + 'insurance and you can withdraw your money at any time.',
    'A modest rate from your own bank, insured and with your money available when you want it. Nothing here is '
      + 'too good to be true.'],
  ['money', 3, true,
    'A polished website and a smiling advisor on YouTube offer a "guaranteed 30% monthly return" with "zero risk", '
      + 'and say spots in the program close tonight.',
    'No real investment guarantees high returns with no risk. Pressure to decide tonight is meant to stop you '
      + 'from checking. Real advisors are registered and never rush you.'],
];
