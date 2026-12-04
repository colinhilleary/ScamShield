// Labelled messages for the scam check (End User story 13). Each is written to look like something a person
// really receives. `scam: true` messages should come back as medium or high, `scam: false` ones as low.
// Used by test/scanner.test.js (rules only, offline) and scripts/evalScanner.js (the full check, with Gemini).
// Add a message here whenever the checker gets one wrong, so it can't get it wrong again unnoticed.

export const SCAN_MESSAGES = [
  // --- Scams ---
  {
    scam: true,
    name: 'IRS gift card threat',
    text: 'This is Officer Daniels with the IRS. You owe $2,400 in back taxes. A warrant has been issued for your arrest unless you pay today with Google Play gift cards. Do not tell anyone about this call.',
  },
  {
    scam: true,
    name: 'grandchild bail',
    text: "Grandma it's me, I'm in trouble. I was in a car accident and I'm in jail. I need $3,000 for bail right away. Please don't tell Mom and Dad. My lawyer will send a courier to pick up the cash.",
  },
  {
    scam: true,
    name: 'toll text',
    text: 'USPS-Toll: Your vehicle has an unpaid toll balance of $6.99. Pay within 24 hours to avoid a late fee and license suspension: https://ezpass-tollpay.xyz/pay',
  },
  {
    scam: true,
    name: 'PayPal lookalike link',
    text: 'Dear customer, we noticed unusual activity on your PayPal account. Your account has been limited. Verify your identity at http://paypa1-secure-login.com/verify to restore access.',
  },
  {
    scam: true,
    name: 'bank verification code',
    text: 'Chase Fraud Dept: We blocked a $950 charge. To cancel it, reply with the verification code we just sent you.',
  },
  {
    scam: true,
    name: 'package redelivery',
    text: 'FedEx: Your package could not be delivered due to an incomplete address. Update your details within 12 hours: bit.ly/3xFedexRe',
  },
  {
    scam: true,
    name: 'lottery prize fee',
    text: 'Congratulations! You have won $850,000 in the International Lottery. To claim your prize, send the $499 processing fee by Western Union.',
  },
  {
    scam: true,
    name: 'tech support pop-up',
    text: 'WARNING: Your computer has been infected. Call Microsoft Support immediately at 1-888-555-0142. Do not shut down your computer or your files will be deleted. A technician will connect with AnyDesk.',
  },
  {
    scam: true,
    name: 'romance crypto',
    text: "My love, I found a great investment for us. If you put $5,000 into Bitcoin through my friend's platform you will double it in a week. Keep this between us for now, okay?",
  },
  {
    scam: true,
    name: 'Social Security suspended',
    text: 'Your Social Security number has been suspended due to suspicious activity. Press 1 to speak to an officer now or legal action will be taken against you.',
  },
  {
    scam: true,
    name: 'Amazon order with IP link',
    text: 'Amazon: Your order of an iPhone 15 Pro ($1,299.00) has been placed. If you did not make this purchase, cancel it here: http://192.168.44.21/amazon/cancel',
  },
  {
    scam: true,
    name: 'utility shut-off',
    text: 'FINAL NOTICE: Your electricity will be disconnected in 30 minutes due to an overdue balance. Pay now with a Bitcoin ATM or a prepaid card to avoid shut-off.',
  },
  {
    scam: true,
    name: 'job overpayment',
    text: "Hi, I'm sending you a check for $2,850 for the mystery shopper job. Deposit it, keep $300 for yourself, and wire transfer the rest to our supplier today.",
  },
  {
    scam: true,
    name: 'Medicare card',
    text: 'Medicare is issuing new cards. To keep your benefits, please confirm your Medicare number and Social Security number with our agent today.',
  },

  // --- Legitimate ---
  {
    scam: false,
    name: 'lunch plans',
    text: 'See you at lunch on Tuesday. I booked the table for noon.',
  },
  {
    scam: false,
    name: 'real two-factor code',
    text: 'Your Google verification code is 482913. Don\'t share this code with anyone. Google will never ask you for it.',
  },
  {
    scam: false,
    name: 'pharmacy ready',
    text: 'Walgreens: Your prescription is ready for pickup at the Main St store. Reply STOP to opt out.',
  },
  {
    scam: false,
    name: 'doctor reminder',
    text: 'Reminder: You have an appointment with Dr. Patel at Riverside Urgent Care on Thursday at 2:30 PM. Call the office if you need to reschedule.',
  },
  {
    scam: false,
    name: 'family photos',
    text: 'Hi Grandpa! Here are the photos from Sam\'s birthday party. Love you, see you at Thanksgiving.',
  },
  {
    scam: false,
    name: 'statement ready',
    text: 'Your monthly statement is ready. Sign in to the app or visit chase.com to view it.',
  },
  {
    scam: false,
    name: 'password changed notice',
    text: 'You changed your password on December 2. If this was you, there is nothing else to do.',
  },
  {
    scam: false,
    name: 'church newsletter',
    text: 'The church bake sale is this Saturday from 9 to noon. Volunteers please bring baked goods by 8:30.',
  },
  {
    scam: false,
    name: 'delivery update',
    text: 'Your Amazon order has shipped and will arrive Friday. Track it in Your Orders on amazon.com.',
  },
  {
    scam: false,
    name: 'library hold',
    text: 'The book you placed on hold, "The Thursday Murder Club", is ready to pick up at the library desk until Dec 12.',
  },
];
