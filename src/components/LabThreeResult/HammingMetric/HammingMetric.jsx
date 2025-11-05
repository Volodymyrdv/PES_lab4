import { useContext, useState, useRef, useEffect } from 'react';
import './HammingMetric.css';
import { SessionContext } from '../../../context/SessionContext';

const HammingMetric = ({ matrix, criterion, calculateSignal }) => {
  const getPhoneNames = (n) => {
    return Array.from({ length: n }).map((_, k) => {
      const p = Array.isArray(originalPhones) ? originalPhones.find((ph) => ph.id === k + 1) : null;
      return p ? p.phone : `${k + 1}`;
    });
  };

  const colorClassFor = (cell) => {
    if (cell === 1) return 'hm-cell-green';
    if (cell === -1) return 'hm-cell-red';
    return 'hm-cell-white';
  };

  const getUpperTriangular = (mat) => {
    const nRows = mat.length;
    const upperTriangular = [];
    for (let i = 0; i < nRows; i++) {
      for (let j = i + 1; j < nRows; j++) {
        upperTriangular.push(mat[i][j]);
      }
    }
    return upperTriangular;
  };

  const matrixUpdate = (arr) => {
    const n = arr.length;
    const m = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < n; j++) {
        row.push(i === j ? 0 : 1);
      }
      m.push(row);
    }
    for (let i = 0; i < n; i++) {
      for (let k = i; k > 0; k--) {
        const from = arr[i].id - 1;
        const to = arr[k - 1].id - 1;
        m[from][to] = -1;
      }
    }
    return m;
  };

  const renderMatrixWithHeaders = (mat, colorize = false) => {
    if (!Array.isArray(mat) || mat.length === 0) return null;
    const nRows = mat.length;
    const nCols = Array.isArray(mat[0]) ? mat[0].length : 0;
    const colNames = getPhoneNames(nCols);
    const rowNames = getPhoneNames(nRows);

    return (
      <table className='hm-table'>
        <thead>
          <tr>
            <th className='hm-corner' />
            {colNames.map((cn, ci) => (
              <th key={ci} className='hm-colHeader'>
                {cn}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {mat.map((row, ri) => (
            <tr key={ri}>
              <th className='hm-rowHeader'>{rowNames[ri]}</th>
              {Array.isArray(row)
                ? row.map((cell, ci) => (
                    <td key={ci} className={colorize ? colorClassFor(cell) : 'hm-cell'}>
                      {String(cell)}
                    </td>
                  ))
                : Object.values(row).map((cell, ci) => (
                    <td key={ci} className='hm-cell'>
                      {String(cell)}
                    </td>
                  ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const { originalPhones } = useContext(SessionContext) || {};
  const [results, setResults] = useState(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const cancelRef = useRef(false);

  function* generatePermutations(arr) {
    // simple Heap's algorithm generator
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

  const handleCalculate = () => {
    if (!Array.isArray(matrix) || matrix.length === 0 || !Array.isArray(matrix[0])) {
      setResults({ error: 'Немає валідних матриць експертів.' });
      return;
    }
    const n = matrix[0].length;
    if (n <= 0) {
      setResults({ error: 'Немає елементів для перестановки.' });
      return;
    }

    const TOP_K = 300;
    const RANDOM_TRIES = 300;
    const LOCAL_IMPROVE_SWAPS = 500;

    const crit = String(criterion || '')
      .toLowerCase()
      .trim();
    const isMix = crit.includes('mix') || crit.includes('minmax') || crit === 'minmax';
    const cmpAdd = (a, b) => a.total - b.total || a.max - b.max;
    const cmpMix = (a, b) => a.max - b.max || a.total - b.total;
    const comparator = isMix ? cmpMix : cmpAdd;
    const objective = (row) => (isMix ? row.max : row.total);

    const base = Array.from({ length: n }, (_, i) => i + 1);

    const expertTris = matrix.map((expertMat) => getUpperTriangular(expertMat));
    const scorePermutation = (perm) => {
      const permPhones = perm.map((val) => ({ id: val }));
      const permMatrix = matrixUpdate(permPhones);
      const permTri = getUpperTriangular(permMatrix);
      const perExpertDiffs = expertTris.map((expertTri) => {
        let sum = 0;
        for (let i = 0; i < expertTri.length; i++) {
          sum += Math.abs(expertTri[i] - permTri[i]);
        }
        return sum;
      });
      const total = perExpertDiffs.reduce((a, b) => a + b, 0);
      const max = perExpertDiffs.length ? Math.max(...perExpertDiffs) : 0;
      return { permutation: perm.slice(), perExpertSums: perExpertDiffs, total, max, permTri };
    };

    // compute best single permutation for both modes

    const computeBestForMode = async (isMix) => {
      const comparator = isMix ? cmpMix : cmpAdd;
      const objective = (row) => (isMix ? row.max : row.total);

      // small n: brute force
      if (n <= 10) {
        const gen = generatePermutations(base);
        let next = gen.next();
        let best = null;
        while (!next.done && !cancelRef.current) {
          const scored = scorePermutation(next.value);
          if (!best || comparator(scored, best) < 0) best = scored;
          next = gen.next();
        }
        return { best, limited: false };
      }

      // large n: heuristic candidates then choose best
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
        for (let ei = 0; ei < matrix.length; ei++) {
          const v = Number(matrix[ei][obj - 1]);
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

    (async () => {
      cancelRef.current = false;
      setRunning(true);
      setProgress(0);
      const addRes = await computeBestForMode(false);
      const mixRes = await computeBestForMode(true);
      setRunning(false);
      setResults({
        n,
        bestAdd: addRes.best,
        bestMix: mixRes.best,
        limitedAdd: addRes.limited,
        limitedMix: mixRes.limited
      });
    })();
  };

  // trigger calculation when parent signals (only when > 0 to avoid auto-run on mount)
  useEffect(() => {
    if (typeof calculateSignal === 'number' && calculateSignal > 0) {
      handleCalculate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calculateSignal]);

  const isArray = Array.isArray(matrix);
  const isArrayOfMatrices = isArray && matrix.every((m) => Array.isArray(m) && Array.isArray(m[0]));
  const is2D = isArray && Array.isArray(matrix[0]);

  return (
    <div className='hm-container'>
      {/* calculation is triggered by parent via calculateSignal prop */}

      <div className='hm-matrixWrapper'>
        {isArrayOfMatrices ? (
          matrix.map((expertMatrix, ei) => (
            <div key={ei} className='hm-expertBlock'>
              <h3>Експерт №{ei + 1}</h3>
              {renderMatrixWithHeaders(expertMatrix, true)}
            </div>
          ))
        ) : is2D ? (
          renderMatrixWithHeaders(matrix, true)
        ) : (
          <pre className='hm-pre'>{JSON.stringify(matrix, null, 2)}</pre>
        )}
      </div>

      {results && (results.bestAdd || results.bestMix) && (
        <div style={{ overflowX: 'auto', marginTop: 16 }}>
          {running && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ width: '100%', background: '#eee', height: 8, borderRadius: 4 }}>
                <div
                  style={{
                    width: `${Math.round(progress * 100)}%`,
                    background: '#4caf50',
                    height: 8,
                    borderRadius: 4
                  }}
                />
              </div>
              <div style={{ fontSize: 12, marginTop: 4 }}>
                {Math.round(progress * 100)}% processed
              </div>
            </div>
          )}

          {(() => {
            const renderSingle = (title, row) => {
              if (!row)
                return (
                  <div style={{ marginBottom: 12 }}>
                    <h3>{title}</h3>
                    <div className='hm-pre'>Немає результату</div>
                  </div>
                );

              return (
                <div style={{ marginBottom: 16 }}>
                  <h3>{title}</h3>

                  {/* Old summary table */}
                  <div style={{ marginBottom: 8 }}>
                    <table className='rm-table'>
                      <thead>
                        <tr>
                          <th>Перестановка</th>
                          {row.perExpertSums.map((_, ei) => (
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
                          <td style={{ whiteSpace: 'nowrap' }}>{row.permutation.join(' - ')}</td>
                          {row.perExpertSums.map((s, i) => (
                            <td key={i}>
                              <strong>{s}</strong>
                            </td>
                          ))}
                          <td>
                            <strong>{row.total}</strong>
                          </td>
                          <td>
                            <strong>{row.max}</strong>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* New detailed per-expert breakdown */}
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
                      {(() => {
                        const perSums = Array.isArray(row.perExpertSums) ? row.perExpertSums : [];
                        const total = Number(row.total) || perSums.reduce((a, b) => a + b, 0);
                        const ratios = perSums.map((s) =>
                          s === 0 ? Number.POSITIVE_INFINITY : total / s
                        );
                        const zeroIndices = perSums
                          .map((s, i) => (s === 0 ? i : -1))
                          .filter((i) => i >= 0);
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

                        return perSums.map((s, i) => (
                          <tr key={i}>
                            <td>Експерт {i + 1}</td>
                            <td>
                              <strong>{s}</strong>
                            </td>
                            <td>
                              {(Number.isFinite(normalized[i]) ? normalized[i] : 0).toFixed(4)}
                            </td>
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
                        ));
                      })()}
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
              );
            };

            return (
              <div>
                {renderSingle('Additivity (адитивність) - найкращий', results.bestAdd)}
                {renderSingle('MinMax (minmax) - найкращий', results.bestMix)}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};

export default HammingMetric;
