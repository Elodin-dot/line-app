import { useMemo } from 'react';
import { View } from 'react-native';

import { QUIET_ZONE, qrMatrix, qrRuns } from './qr';

/**
 * A scannable QR code: night green squares on ivory, with the empty border scanners need.
 * Squares are a whole number of pixels so no hairline gaps appear between them.
 */
export function QrCode({ value, size = 260 }: { value: string; size?: number }) {
  const { runs, modules } = useMemo(() => {
    const matrix = qrMatrix(value);
    return { runs: qrRuns(matrix), modules: matrix.length };
  }, [value]);
  const cell = Math.max(2, Math.floor(size / (modules + QUIET_ZONE * 2)));
  const side = cell * (modules + QUIET_ZONE * 2);

  return (
    <View
      accessible
      accessibilityLabel="QR code with your Line link"
      style={{ width: side, height: side, backgroundColor: '#F4F8FB' }}
    >
      {runs.map((run) => (
        <View
          key={`${run.row}-${run.col}`}
          style={{
            position: 'absolute',
            left: (run.col + QUIET_ZONE) * cell,
            top: (run.row + QUIET_ZONE) * cell,
            width: run.len * cell,
            height: cell,
            backgroundColor: '#0D1424',
          }}
        />
      ))}
    </View>
  );
}
