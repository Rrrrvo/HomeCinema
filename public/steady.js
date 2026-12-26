// Ровный битрейт. Браузер сам снижает качество при заторе, и это правильно, но возвращает его
// очень медленно: после секундной заминки Wi-Fi картинка мутная ещё минуту-две. Поэтому, как только
// сеть успокоилась, мы подсказываем ему прежний уровень. Если сеть его не держит, значит, она
// и правда узкая: встаём чуть ниже предела, чтобы не дёргаться, и пробуем выше всё реже.
const LOWEST = 1.2e6;
const CALM = 4;       // секунд тишины, после которых пробуем вернуть уровень
const TRIAL = 6;      // сколько смотрим, прижился ли он
const HOLD = 20;      // пауза после неудачи, дальше удваивается
const HOLD_MAX = 300;

export function createSteady() {
  let limit = 0;      // сколько разрешил ведущий
  let level = 0;      // сколько даём сейчас
  let hold = HOLD;
  let nextTry = 0;
  let calmSince = 0;
  let baseRtt = Infinity;
  let trial = null;   // {target, at}

  // Возвращает {level, hint}: hint — оценка сети, которую надо подсказать браузеру (или 0).
  function update({ now, limit: wanted, estimate, loss, rtt }) {
    if (wanted !== limit) {
      level = limit = wanted;
      hold = HOLD;
      trial = null;
      nextTry = now + 12; // первые секунды браузер разгоняется сам
      calmSince = now;
    }
    if (rtt > 0) baseRtt = Math.min(rtt, baseRtt + 0.0005);
    if (loss > 0.03 || rtt > baseRtt + 0.08) calmSince = now;
    if (!estimate) return { level, hint: 0 };

    if (trial) {
      const age = now - trial.at;
      if (age > 1.5 && estimate < trial.target * 0.85) {
        level = Math.max(LOWEST, Math.min(estimate, trial.target * 0.9));
        nextTry = now + hold;
        hold = Math.min(HOLD_MAX, hold * 2);
        trial = null;
      } else if (age >= TRIAL) {
        hold = Math.max(HOLD, hold / 2);
        trial = null;
      }
      return { level, hint: 0 };
    }

    const sunk = estimate < level * 0.9;
    if (now < nextTry || now - calmSince < CALM || (!sunk && level >= limit)) return { level, hint: 0 };
    if (!sunk) level = Math.min(limit, level * 1.25);
    trial = { target: level, at: now };
    return { level, hint: level * 1.1 };
  }
  return { update, limited: () => level > 0 && level < limit * 0.98 };
}
