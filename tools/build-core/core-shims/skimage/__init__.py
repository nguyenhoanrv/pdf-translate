"""Trimmed-down scikit-image for the bundled core only: BabelDOC only uses `skimage.metrics.structural_similarity`.

scikit-image pulls in scipy, networkx, imageio, tifffile (about 105 MB in the core) just for that one function;
tools/build-core/build-core.py prunes the real packages and copies this directory into site-packages. When running from the repo,
BabelDOC still uses the real scikit-image.
"""
