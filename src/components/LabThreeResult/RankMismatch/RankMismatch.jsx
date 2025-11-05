import { useState, useContext, useEffect } from 'react';
import './RankMismatch.css';
import { SessionContext } from '../../../context/SessionContext';

const RankMismatch = ({ ranks, criterion, calculateSignal }) => {
  const [permutationResults, setPermutationResults] = useState(null);
  const { originalPhones } = useContext(SessionContext) || {};

  // Генератор перестановок (Heap's algorithm)
  function* generatePermutationsGenerator(arr) {
    const n = arr.length;
    const a = arr.slice();
    const c = Array(n).fill(0);
    yield a.slice();
    let i = 0;
    while (i < n) {
      if (c[i] < i) {
        if (i % 2 === 0) {
          [a[0], a[i]] = [a[i], a[0]];
        } else {
          [a[c[i]], a[i]] = [a[i], a[c[i]]];
        }
        yield a.slice();
        c[i] += 1;
        i = 0;
      } else {
        c[i] = 0;
        i += 1;
      }
    }
  }

  // Обчислення "score" для перестановки
  const scorePermutation = (permutation) => {
    const n = permutation.length;
    const perExpertDiffs = ranks.map((expertRanks) => {
      const diffs = [];
      let sum = 0;
      for (let obj = 1; obj <= n; obj++) {
        const expertRank = Number(expertRanks[obj - 1]);
        const permRank = Number(permutation[obj - 1]);
        const diff =
          Number.isFinite(expertRank) && Number.isFinite(permRank)
            ? Math.abs(expertRank - permRank)
            : 0;
        diffs.push(diff);
        sum += diff;
      }
      return { diffs, sum };
    });

    const perExpert = perExpertDiffs.map((d) => d.sum);
    const total = perExpert.reduce((a, b) => a + b, 0);
    const max = perExpert.length ? Math.max(...perExpert) : 0;

    return { permutation, perExpert, perExpertDiffs, total, max };
  };

  // Основна функція обчислення
  const handleCalculate = () => {
    if (!Array.isArray(ranks) || ranks.length === 0 || !Array.isArray(ranks[0])) {
      setPermutationResults({
        error: 'Немає валідних рангових даних (потрібен масив масивів).'
      });
      return;
    }

    const n = ranks[0].length;
    if (n <= 0) {
      setPermutationResults({ error: 'Немає елементів для перестановки.' });
      return;
    }

    const base = Array.from({ length: n }, (_, i) => i + 1);
    const TOP_K = 200;
    const RANDOM_TRIES = 300;
    const LOCAL_IMPROVE_SWAPS = 500;

    const cmpAdd = (a, b) => a.total - b.total || a.max - b.max;
    const cmpMix = (a, b) => a.max - b.max || a.total - b.total;

    // Обчислення найкращої перестановки для заданого режиму
    const computeBestForMode = async (isMix) => {
      const comparator = isMix ? cmpMix : cmpAdd;
      const objective = (row) => (isMix ? row.max : row.total);

      // Малий n: перебір усіх перестановок
      if (n <= 10) {
        const gen = generatePermutationsGenerator(base);
        let next = gen.next();
        let best = null;
        while (!next.done) {
          const scored = scorePermutation(next.value);
          if (!best || comparator(scored, best) < 0) best = scored;
          next = gen.next();
        }
        return { best, limited: false };
      }

      // Великий n: евристика та локальні поліпшення
      const candidates = [];
      const seen = new Set();
      const pushCandidate = (p) => {
        const key = p.join(',');
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push(p.slice());
        }
      };

      pushCandidate(base.slice());

      const avg = [];
      for (let obj = 1; obj <= n; obj++) {
        let sum = 0;
        let count = 0;
        for (let ei = 0; ei < ranks.length; ei++) {
          const v = Number(ranks[ei][obj - 1]);
          if (Number.isFinite(v)) {
            sum += v;
            count++;
          }
        }
        avg.push({ id: obj, avg: count ? sum / count : Number.POSITIVE_INFINITY });
      }

      const consensus = avg
        .slice()
        .sort((a, b) => a.avg - b.avg)
        .map((x) => x.id);
      pushCandidate(consensus);
      pushCandidate(consensus.slice().reverse());

      const rand = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;

      for (let t = 0; t < RANDOM_TRIES; t++) {
        const p = base.slice();
        for (let i = p.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [p[i], p[j]] = [p[j], p[i]];
        }

        let bestP = p.slice();
        let bestScore = objective(scorePermutation(bestP));

        for (let iter = 0; iter < LOCAL_IMPROVE_SWAPS; iter++) {
          const i = rand(0, n - 1);
          const j = rand(0, n - 1);
          if (i === j) continue;
          [bestP[i], bestP[j]] = [bestP[j], bestP[i]];
          const row = scorePermutation(bestP);
          const val = objective(row);
          if (val < bestScore) {
            bestScore = val;
          } else {
            [bestP[i], bestP[j]] = [bestP[j], bestP[i]];
          }
        }
        pushCandidate(bestP);
      }

      const scoredAll = candidates.map((p) => scorePermutation(p));
      scoredAll.sort(comparator);
      const best = scoredAll.length ? scoredAll[0] : null;
      return { best, limited: true };
    };

    // Запуск обчислення для обох режимів
    (async () => {
      const addRes = await computeBestForMode(false);
      const mixRes = await computeBestForMode(true);
      setPermutationResults({
        n,
        bestAdd: addRes.best,
        bestMix: mixRes.best,
        limitedAdd: addRes.limited,
        limitedMix: mixRes.limited
      });
    })();
  };

  // Виклик розрахунку при зміні calculateSignal
  useEffect(() => {
    if (typeof calculateSignal === 'number' && calculateSignal > 0) {
      handleCalculate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calculateSignal]);

  return (
    <div className='rm-container'>
      {/* Вивід рангових даних експертів */}
      {ranks.map((rank, index) => (
        <div key={index} className='rm-expertCard'>
          <h2 className='rm-expertTitle'>Експерт №{index + 1}</h2>
          <div className='rm-ranksRow'>
            {Array.isArray(rank) && rank.length > 0 ? (
              rank.map((r, idx) => (
                <span className='rm-rankBadge' key={idx}>
                  {r}
                </span>
              ))
            ) : (
              <span className='rm-empty'>Немає рангових даних</span>
            )}
          </div>
        </div>
      ))}

      {/* Вивід помилки */}
      {permutationResults && permutationResults.error && (
        <div className='rm-empty'>{permutationResults.error}</div>
      )}

      {/* Вивід результатів */}
      {permutationResults &&
        (permutationResults.bestAdd || permutationResults.bestMix) &&
        (() => {
          const n = permutationResults.n;
          const phones = originalPhones || [];
          const phoneNames = Array.from({ length: n }).map((_, k) => {
            const p = phones.find((ph) => ph.id === k + 1);
            return p ? p.phone : `${k + 1}`;
          });

          const renderSingleResult = (title, row) => {
            if (!row)
              return (
                <div style={{ marginBottom: 12 }}>
                  <h3>{title}</h3>
                  <div className='rm-empty'>Немає результату</div>
                </div>
              );

            const perSums = Array.isArray(row.perExpert) ? row.perExpert : [];
            const total = Number(row.total) || perSums.reduce((a, b) => a + b, 0);
            const ratios = perSums.map((s) => (s === 0 ? Number.POSITIVE_INFINITY : total / s));
            const zeroIndices = perSums.map((s, i) => (s === 0 ? i : -1)).filter((i) => i >= 0);
            let normalized = [];
            if (zeroIndices.length > 0) {
              normalized = perSums.map((_, i) =>
                zeroIndices.includes(i) ? 1 / zeroIndices.length : 0
              );
            } else {
              const sumRatios = ratios.reduce((a, b) => a + b, 0);
              normalized = ratios.map((r) => (sumRatios === 0 ? 0 : r / sumRatios));
            }
            const maxNorm = normalized.length
              ? Math.max(...normalized.map((v) => (Number.isFinite(v) ? v : 0)))
              : 0;
            const ideal = normalized.map((v) =>
              maxNorm === 0 ? 0 : Number.isFinite(v) ? v / maxNorm : 0
            );

            return (
              <div style={{ marginBottom: 16 }}>
                <h3>{title}</h3>

                {/* Таблиця підсумків */}
                <div style={{ marginBottom: 8 }}>
                  <table className='rm-table'>
                    <thead>
                      <tr>
                        <th>Перестановка</th>
                        {row.perExpert.map((_, ei) => (
                          <th key={ei} className='rm-expertHeader'>
                            Експерт {ei + 1}
                          </th>
                        ))}
                        <th>СУМ</th>
                        <th>Макс</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{row.permutation.join(' - ')}</td>
                        {row.perExpert.map((s, i) => (
                          <td className='rm-expertSum' key={i}>
                            <strong>{s}</strong>
                          </td>
                        ))}
                        <td className='rm-total'>
                          <strong>{row.total}</strong>
                        </td>
                        <td className='rm-max'>
                          <strong>{row.max}</strong>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* Детальна таблиця по експертах */}
                <div style={{ overflowX: 'auto' }}>
                  <div style={{ marginBottom: 8 }}>
                    <strong>Перестановка:</strong> {row.permutation.join(' - ')}
                  </div>
                  <table className='rm-table'>
                    <thead>
                      <tr>
                        <th>Експерт</th>
                        <th>Відстань</th>
                        <th>Нормалізація</th>
                        <th>Нормалізація (%)</th>
                        <th>Ідеалізація</th>
                        <th>Ідеалізація (%)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perSums.map((s, i) => (
                        <tr key={i}>
                          <td>Експерт {i + 1}</td>
                          <td className='rm-expertSum'>
                            <strong>{s}</strong>
                          </td>
                          <td>{(Number.isFinite(normalized[i]) ? normalized[i] : 0).toFixed(4)}</td>
                          <td>
                            {Number.isFinite(normalized[i])
                              ? (normalized[i] * 100).toFixed(2)
                              : '0.00'}
                            %
                          </td>
                          <td>{(Number.isFinite(ideal[i]) ? ideal[i] : 0).toFixed(4)}</td>
                          <td>
                            {Number.isFinite(ideal[i]) ? (ideal[i] * 100).toFixed(2) : '0.00'}%
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td style={{ fontWeight: 700 }}>Всього</td>
                        <td style={{ fontWeight: 700 }}>{row.total}</td>
                        <td />
                        <td />
                        <td />
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          };

          return (
            <div>
              {renderSingleResult(
                'Additivity (адитивність) - найкращий',
                permutationResults.bestAdd
              )}
              {renderSingleResult('MinMax (minmax) - найкращий', permutationResults.bestMix)}
            </div>
          );
        })()}
    </div>
  );
};

export default RankMismatch;
