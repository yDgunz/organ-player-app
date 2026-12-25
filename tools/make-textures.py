"""Draws the wood in textures/. Needs numpy and Pillow."""
import numpy as np
from PIL import Image

rng = np.random.default_rng(49)

def noise(h, w, sy, sx):
    """Smooth random noise that tiles; sy and sx are how far it stretches."""
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None]
    spectrum = np.fft.rfft2(rng.normal(size=(h, w))) * np.exp(-2 * np.pi**2 * ((fy * sy)**2 + (fx * sx)**2))
    out = np.fft.irfft2(spectrum, (h, w))
    return (out - out.mean()) / out.std()

def shade(value, stops):
    at, colors = zip(*stops)
    colors = np.array([[int(c[i:i + 2], 16) for i in (0, 2, 4)] for c in colors])
    return np.stack([np.interp(value, at, colors[:, i]) for i in range(3)], -1)

def wood(h, w, stops):
    """Grain running from left to right."""
    y = np.arange(h)[:, None] / h
    drift = noise(h, w, 46, 330) * .30 + noise(h, w, 14, 170) * .05
    rings = (y * 9 + drift * 3.1) % 1                       # 9 whole bands, so it tiles
    rings = np.where(rings < .8, rings / .8, (1 - rings) / .2)  # slow growth, then a sharp dark line
    fibre = noise(h, w, .8, 60)
    pores = np.clip(noise(h, w, .55, 16) - 1.5, 0, None)
    sheen = noise(h, w, 60, 90)
    v = .56 - .24 * rings**1.6 + .055 * fibre + .03 * sheen - .16 * pores
    return shade(np.clip(v, 0, 1), stops)

def save(name, pixels, quality):
    Image.fromarray(np.clip(pixels, 0, 255).astype('uint8')).save(f'textures/{name}.webp', quality=quality, method=6)

walnut = wood(512, 1024, [(0, '120905'), (.3, '2b170e'), (.5, '4a2a1a'), (.7, '6b4129'), (1, '8d5c3b')])
save('walnut', walnut, 82)
save('walnut-upright', walnut.transpose(1, 0, 2), 82)
