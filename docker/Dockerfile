# syntax=docker/dockerfile:1
# Build context: the repository root (docker build -f docker/Dockerfile .)

# 1. Web client (client/ has a package.json with a "build" script that writes client/dist)
FROM node:22-alpine AS web
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
# transit:verify checks the vendored PIN gate (server/TransitAuth.cs)
COPY server/Line.Server/Transit/ /src/server/Line.Server/Transit/
# transit:verify also checks the vendored Windows app icons
COPY windows/Line.Windows/*.ico windows/Line.Windows/*.png /src/windows/Line.Windows/
# The build has no .git: pass the short commit hash (docker build --build-arg LINE_COMMIT=$(git rev-parse --short HEAD))
# so Settings > About shows it (client/build-info.ts); unset shows "dev".
ARG LINE_COMMIT=
ENV LINE_COMMIT=$LINE_COMMIT
RUN npm run transit:verify && npm run build && npm run build:tizen

# 2. Companion server, Native AOT
FROM mcr.microsoft.com/dotnet/sdk:11.0-alpine AS server
RUN apk add --no-cache clang build-base zlib-dev
ARG TARGETARCH
WORKDIR /src
COPY server/ server/
RUN case "$TARGETARCH" in \
      arm64) RID=linux-musl-arm64 ;; \
      *)     RID=linux-musl-x64 ;; \
    esac \
 && dotnet publish server/Line.Server -c Release -r "$RID" -o /out \
 && rm -f /out/*.pdb /out/*.dbg

# 3. Runtime
FROM mcr.microsoft.com/dotnet/runtime-deps:11.0-alpine
# dwebp converts Suwayomi's WebP covers for the Smart Hub Preview posters (WebpConverter.cs).
RUN apk add --no-cache libwebp-tools \
 && addgroup -S line && adduser -S -G line -H -s /sbin/nologin line \
 && mkdir /data /books /transit && chown line:line /data /books /transit
WORKDIR /app
# The binary plus the native SQLite library (libe_sqlite3.so) published next to it.
COPY --from=server /out/ ./
COPY --from=web /src/client/dist ./wwwroot
# The TV app's in-app update bundle (manifest.json, app.js, app.css), served at /tv/.
COPY --from=web /src/client/dist-tizen/tv ./wwwroot/tv
ENV LINE_PORT=7337 LINE_DATA=/data LINE_BOOKS_DIRS=/books LINE_WEB_ROOT=/app/wwwroot SUWAYOMI_URL=http://suwayomi:4567
USER line
VOLUME /data /transit
EXPOSE 7337
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD sh -c 'wget -q -O /dev/null "http://127.0.0.1:${LINE_PORT}/api/health"' || exit 1
ENTRYPOINT ["/app/line-server"]
