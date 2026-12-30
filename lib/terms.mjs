// The terms and conditions, shared by the page, the agree dialog and the PDF.
import { IDLE_MS } from './rules.mjs';

// Fill these in. Until a licence number is here, the page does not claim to be licensed.
// The business name is the one set in the admin dashboard; it is passed in.
// An empty value is left out of the text altogether: nothing is claimed that has not been filled in.
export const OPERATOR = { registration: '', address: '', licence: '' };
export const UPDATED = '29 December 2026';
// Keep this text in step with the game. No tax or turnover rule is described as applied, because the game applies none.
// Have a lawyer check it before taking real stakes.

export const sections = (company) => [
  ['Introduction and regulation', [
    `These Terms govern your use of the website (the "Platform") operated by ${company} ("we", "us").`,
    ...(OPERATOR.registration ? [`${company} is incorporated in Kenya, Registration No. ${OPERATOR.registration}.`] : []),
    ...(OPERATOR.address ? [`Our registered office is at ${OPERATOR.address}.`] : []),
    ...(OPERATOR.licence ? [`We are authorised and regulated by the Gambling Regulatory Authority (GRA) under the Gambling Control Act, 2025, licence number ${OPERATOR.licence}.`] : []),
    'By registering, depositing or playing, you confirm that you have read, understood and agreed to these Terms.',
  ]],
  ['Who can play', [
    'Gambling is strictly not for persons under 18. You must be at least 18 and able to enter into a binding contract.',
    'You must be physically in the Republic of Kenya when you place a stake.',
    'You must hold a valid Kenyan national ID, alien ID or passport, and an M-PESA account in your own name.',
    'You must not be an employee, director, shareholder or key contractor of the operator.',
    'You must not be on the GRA self-exclusion register or our own self-exclusion list.',
  ]],
  ['Your account and identity checks', [
    'One account per person, phone number, ID or passport number and IP address. Duplicate accounts are closed, and bonuses or unpaid winnings on them may be forfeited.',
    'Give accurate information. Under anti-money-laundering law and GRA rules we may ask for your ID or passport, KRA PIN certificate and proof of source of funds at any time, particularly before approving a withdrawal.',
    'Your account is linked to your phone number and PIN. Keep them safe: a stake or transaction made through your account is treated as yours.',
  ]],
  ['Deposits and withdrawals', [
    'All amounts are in Kenyan shillings.',
    'Deposits must come from an M-PESA account registered in your own name. Third-party deposits are not allowed and are returned to the sender, less any statutory deductions.',
    'Withdrawals are paid only to the mobile number on your account. They are checked before payment.',
    'The minimum, maximum and any fee are shown when you deposit or withdraw. Mobile network limits also apply.',
  ]],
  ['Taxes', [
    'Kenyan law may impose tax on betting deposits, payouts or winnings. You are responsible for any tax that is yours to pay.',
    'No tax is currently deducted on the Platform. We will update these Terms before any deduction starts.',
  ]],
  ['Stakes, rounds and settlement', [
    'A round counts only once our server accepts it and gives it a round number. The stake is then taken and cannot be cancelled or changed.',
    'Each apple raises your multiplier. You can cash out after any apple.',
    'Any apple, including the first, can be poisoned. A poisoned apple loses the stake, and so does running into any part of the snake.',
    `Refreshing the page carries the round on. Signing out, or staying away for ${IDLE_MS / 60000} minutes, loses the stake, including anything built up.`,
    'Which apple is poisoned is sealed before the round starts. You can check it afterwards under History.',
    'If a round is accepted or settled wrongly because of a system or human error, we may void it and return the stake, or correct the payment.',
  ]],
  ['Auto cash-out and auto bet', [
    'Auto cash-out pays at the first apple that reaches the multiplier you chose. It does not protect you from a poisoned apple or a collision before then.',
    'Auto bet starts rounds at your chosen stake until the number you picked is done or you stop it. You are responsible for every round it starts, and you still steer the snake.',
  ]],
  ['Demo money and free stakes', [
    'These are given at our discretion, have an end date and can be withdrawn by us before use.',
    'Demo money has no cash value.',
    'On a free stake you pay nothing; only winnings above the stake are added to your balance.',
  ]],
  ['Referrals', [
    'If someone joins through your invite link, you may receive a share of their first deposit. The rate is shown under Account and can change or end at any time.',
    'A referral bonus must be staked in full before it can be withdrawn.',
    'Referring yourself or using duplicate accounts is not allowed, and bonuses earned that way are forfeited.',
  ]],
  ['Tournaments', ['Entry fee, prizes, runs and closing time are shown before you join.', 'We may remove a player who cheats. A cancelled tournament returns every entry fee.']],
  ['Fair use and suspension', ['Bots, scripts and any tampering with the game are not allowed.', 'We may suspend an account for fraud or a breach of these Terms. A suspended player can still ask to withdraw their balance.']],
  ['Play responsibly', [
    'You can lose what you stake. Never play with money you cannot afford to lose, or to recover losses.',
    'To take a break or exclude yourself, tell us in writing and we will block your account from playing.',
  ]],
  ['Your information', ['We keep your name, phone number and record of rounds and payments to run your account, pay you and meet legal duties.']],
];
