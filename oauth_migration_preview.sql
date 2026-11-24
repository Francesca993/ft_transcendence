#1 [internal] load local bake definitions
#1 reading from stdin 598B done
#1 DONE 0.0s

#2 [internal] load build definition from Dockerfile
#2 transferring dockerfile: 1.00kB done
#2 DONE 0.0s

#3 resolve image config for docker-image://docker.io/docker/dockerfile:1
#3 DONE 0.6s

#4 docker-image://docker.io/docker/dockerfile:1@sha256:4edf897a3ffa55b89f906fc8cc78afdb3f1834cc9c7083565e611a8a7d5fe99e
#4 resolve docker.io/docker/dockerfile:1@sha256:4edf897a3ffa55b89f906fc8cc78afdb3f1834cc9c7083565e611a8a7d5fe99e 0.0s done
#4 CACHED

#5 [internal] load metadata for docker.io/library/node:24.22.0-alpine
#5 DONE 0.5s

#6 [internal] load .dockerignore
#6 transferring context: 118B done
#6 DONE 0.0s

#7 [base 1/3] FROM docker.io/library/node:24.22.0-alpine@sha256:44fce696f38ba8c987c4db89954051000bbd05ffd8d8659ba15ed4a8602e937f
#7 resolve docker.io/library/node:24.22.0-alpine@sha256:44fce696f38ba8c987c4db89954051000bbd05ffd8d8659ba15ed4a8602e937f done
#7 DONE 0.0s

#8 [internal] load build context
#8 transferring context: 1.70kB done
#8 DONE 0.0s

#9 [base 2/3] RUN npm install -g npm@12.2.0
#9 CACHED

#10 [prisma 2/5] RUN npm ci
#10 CACHED

#11 [prisma 3/5] COPY prisma.config.ts ./
#11 CACHED

#12 [prisma 4/5] COPY prisma ./prisma
#12 CACHED

#13 [base 3/3] WORKDIR /app
#13 CACHED

#14 [prisma 1/5] COPY package.json package-lock.json ./
#14 CACHED

#15 [prisma 5/5] RUN chown -R node:node /app
#15 CACHED

#16 exporting to image
#16 exporting layers done
#16 exporting manifest sha256:278f603c62a11531d5bb23aa1b295a3e8139dcdd60d06e329ffe5573a1ae350f done
#16 exporting config sha256:47744ec227214a093ffb8ca480e685d4a8706a12289eedf68a0b22aedfc926a0 done
#16 exporting attestation manifest sha256:15d6694a308d35c7c12dde60d86be60941b30a40a726f6af66cb916be3c452e6 done
#16 exporting manifest list sha256:aec56377dd8958207f49c89749d9eec8a367db6ca16c30f080ec79e62bf80998 done
#16 naming to docker.io/library/ft_transcendence-migrate:latest done
#16 unpacking to docker.io/library/ft_transcendence-migrate:latest done
#16 DONE 0.0s

#17 resolving provenance for metadata file
#17 DONE 0.0s
