import * as ort from 'onnxruntime-node';

/**
 * Build an int64 ONNX tensor backed by a BigInt64Array, filling missing entries with zero.
 */
export function toBigIntTensor(values: number[], dims: readonly number[]): ort.Tensor {
  const data = new BigInt64Array(values.length);
  for (let i = 0; i < values.length; i += 1) {
    data[i] = BigInt(values[i] ?? 0);
  }
  return new ort.Tensor('int64', data, [...dims]);
}
