import { useNavigate } from 'react-router';
import RankMismatch from './RankMismatch/RankMismatch';
import HammingMetric from './HammingMetric/HammingMetric';
import { useContext, useState } from 'react';
import { SessionContext } from '../../context/SessionContext';
import './LabThreeResult.css';

const LabThreeResult = () => {
  const navigate = useNavigate();
  const [calculateSignal, setCalculateSignal] = useState(0);

  const { getRankfromExpertData, getMatrixFromExpertData } = useContext(SessionContext);
  return (
    <div>
      <button onClick={() => setCalculateSignal((s) => s + 1)}>Обчислити</button>
      <button onClick={() => navigate('/')}>Go Back</button>
      <div style={{ marginTop: 12 }}>
        <h3>Rank Mismatch</h3>
        <RankMismatch
          ranks={getRankfromExpertData()}
          criterion={''}
          calculateSignal={calculateSignal}
        />
      </div>
      <div style={{ marginTop: 12 }}>
        <h3>Hamming Metric</h3>
        <HammingMetric
          matrix={getMatrixFromExpertData()}
          criterion={''}
          calculateSignal={calculateSignal}
        />
      </div>
    </div>
  );
};

export default LabThreeResult;
