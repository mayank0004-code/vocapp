'use strict';

const inflight = new Map();

function singleFlight(key, fn) {
  if (inflight.has(key)) {
    return inflight.get(key);
  }
  const promise = Promise.resolve()
    .then(fn)
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

function getInflightCount() {
  return inflight.size;
}

module.exports = {
  singleFlight,
  getInflightCount
};
