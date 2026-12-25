// Runs as a worker: page timers slow down when the window is hidden, these don't.
let timer;
onmessage = ({ data }) => {
  clearInterval(timer);
  if (data) timer = setInterval(() => postMessage(0), 25);
};
