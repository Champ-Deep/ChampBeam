import type { VoxelQRProps } from '../components/ui/voxel-qr';

/** Colour props for the Voxel QR tree. Each set was decoded from a top-down render before it was added. */
export type VoxelQrPalette = Pick<
  VoxelQRProps,
  'background' | 'blossomDeep' | 'blossom' | 'blossomLight' | 'grass' | 'grassLight' | 'moss' | 'ground' | 'soil' | 'bark' | 'accent'
>;

/**
 * ChampBeam Paper: terracotta canopy (#B3502F accent), ink trunk, warm canvas ground.
 * The canopy and grass stay dark enough against the canvas for phone cameras to read the code.
 */
export const BEAM_PAPER: VoxelQrPalette = {
  background: '#FBF8F2',
  blossomDeep: '#8f3b20',
  blossom: '#B3502F',
  blossomLight: '#d9805c',
  grass: '#2f4a3a',
  grassLight: '#4f6f52',
  moss: '#6b5a3e',
  ground: '#FBF8F2',
  soil: '#e6d9c3',
  bark: '#241C14',
  accent: '#B3502F',
};
