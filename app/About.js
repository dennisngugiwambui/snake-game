// What the game is, in words. It is in the server's HTML, so search engines can read it before any script runs.
export const FAQ = [
  ['What is Snake Arena?', 'Snake Arena is an online snake game made for players in Kenya. You steer the snake, eat apples to raise your multiplier and cash out before you eat the poisoned one.'],
  ['How do I play the snake game?', 'Choose a stake and start a round. Each apple you eat raises your multiplier, and you can cash out after any apple. A poisoned apple or running into the snake loses the stake.'],
  ['Can I play with M-Pesa?', 'Yes. Deposits and withdrawals use M-Pesa, and all amounts are in Kenyan shillings.'],
  ['How do I know a round was fair?', 'Which apple is poisoned is sealed before the round starts. You can check it afterwards under History.'],
  ['Who can play?', 'You must be 18 or older and in Kenya. Playing for money is betting: you can lose your stake, so only stake what you can afford to lose.'],
];

export default function About({ heading: Heading = 'h2' }) {
  return (
    <section className="about">
      <Heading>Snake Arena: the online snake game in Kenya</Heading>
      <p>Play the classic snake game with a twist. Eat, grow and cash out before the poison, on your phone or computer, with M-Pesa deposits and withdrawals. Join snake tournaments and compete with other players.</p>
      {FAQ.map(([q, a]) => <div key={q}><h3>{q}</h3><p>{a}</p></div>)}
      <p>18+ only. Betting can be addictive. Play responsibly. <a className="textlink" href="/terms">Terms and conditions</a></p>
    </section>
  );
}
