// Long work next to something that moves: await the breather between small pieces of it. It returns at once until the
// pieces have taken `budgetMs`, then after the next frame has been drawn, so no task gets longer than the budget and
// one piece. (A page whose frames have stopped, in a hidden tab, goes on by timer.)

export function breather(budgetMs = 6): () => Promise<void> {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < budgetMs) return;
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 100);
      requestAnimationFrame(() => {
        clearTimeout(timer);
        setTimeout(done);
      });
    });
    since = performance.now();
  };
}
