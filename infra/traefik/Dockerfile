# Config baked into the image: the hosting provider allows no host folder mounts (ADR-0016).
FROM traefik:v3.8.0
COPY traefik.yml /etc/traefik/traefik.yml
COPY dynamic /etc/traefik/dynamic
