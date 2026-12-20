FROM node:24-bookworm-slim AS speech
RUN apt-get update && apt-get install -y --no-install-recommends build-essential cmake ca-certificates curl
WORKDIR /build
RUN curl --fail --silent --show-error --location --retry 3 https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.9.6 -o whisper.tar.gz \
 && echo '7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445  whisper.tar.gz' | sha256sum -c - \
 && tar -xzf whisper.tar.gz --strip-components=1 \
 && cmake -S . -B build -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF \
 && cmake --build build --target whisper-cli -j2
RUN curl --fail --silent --show-error --location --retry 3 https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin -o base-q5.bin \
 && echo '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898  base-q5.bin' | sha256sum -c - \
 && build/bin/whisper-cli -m base-q5.bin -l en -t 2 -np -nt -ng -otxt -of - -f - < samples/jfk.wav | grep -qi 'country'

FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=speech /build/build/bin/whisper-cli /usr/local/bin/whisper-cli
COPY --from=speech /build/base-q5.bin /build/LICENSE /opt/whisper/
COPY network/whisper-model.LICENSE /opt/whisper/
ENV WHISPER_MODEL=/opt/whisper/base-q5.bin WHISPER_CLI=/usr/local/bin/whisper-cli
COPY src/workspace.ts src/search.ts ./src/
COPY network/transcribe.mjs network/server.mjs network/stdio.mjs network/store.mjs network/mcp.mjs ./network/
COPY --chmod=755 network/pwa/ ./network/pwa/
COPY Folio.html ./
RUN chmod 644 package*.json src/*.ts network/*.mjs Folio.html
ENV NODE_ENV=production FOLIO_DATA=/data PORT=3000
USER node
CMD ["node", "network/server.mjs"]
