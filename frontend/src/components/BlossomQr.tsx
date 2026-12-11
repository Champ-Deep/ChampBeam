import { VoxelQR } from './ui/voxel-qr';
import { BEAM_PAPER } from '../lib/voxelQrPalettes';

interface BlossomQrProps {
  /** The address to encode, usually the link that was just created. */
  value: string;
}

/**
 * The share result's QR as a voxel tree standing on the code. Tapping the tree (or pressing Enter or Space)
 * flattens it into a plain, scannable code, so the playful view never hides the working one.
 */
export default function BlossomQr({ value }: BlossomQrProps) {
  return (
    <figure className="cb-blossom-qr">
      <div className="cb-blossom-qr-stage">
        <VoxelQR value={value} showInput={false} {...BEAM_PAPER} style={{ width: '100%', height: '100%', minHeight: 0 }} />
      </div>
      <figcaption>Tap the tree to flatten it into a code a phone can scan.</figcaption>
    </figure>
  );
}
