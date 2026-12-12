# broker-bootstrap: provisions RabbitMQ through its management API (ADR-0008).
# Script baked into the image: the hosting provider allows no host folder mounts (ADR-0016).
FROM alpine:3.25
RUN apk add --no-cache curl
COPY bootstrap.sh /bootstrap/bootstrap.sh
USER 65534:65534
ENTRYPOINT ["sh", "/bootstrap/bootstrap.sh"]
