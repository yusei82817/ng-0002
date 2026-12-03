# Physics and structural support

## Current prototype

The first playable scaffold includes:
- Gravity and basic player collision.
- Block raycasting for breaking and placing.
- A first-pass structural connectivity check.
- A connected block cluster is considered supported when it is connected to a terrain surface block.

## Important limitation

This is **topological support**, not a full engineering simulation. It allows a roof connected to multiple pillars to remain attached to the terrain, but it does not yet calculate stress, bending, compression, material strength, load distribution, or realistic collapse thresholds. Those are later milestones.

The current support pass is intentionally conservative in scope and should not be described as physically accurate structural analysis.

## Planned progression

1. Stable support graph and block connectivity.
2. Per-material density, friction, hardness, and strength data.
3. Load propagation through beams and columns.
4. Bending and compression limits.
5. Detached components falling with collision and momentum.
