import { imageChannels } from './product-model.mjs';

const term = (key) => ({ term: key });
const ui = (key) => ({ ui: key });
const route = (path) => ({ route: path });
const item = (...parts) => parts;
const step = (action, ...parts) => ({ action, parts });
const code = (channel, value, language = 'bash') => ({
  type: 'code',
  channel,
  language,
  value,
});
const routes = (...entries) => ({ type: 'routes', entries });
const composeLiteral = (value) => value.replaceAll('%{', '${');

const releaseChannels = (...facts) => ({
  stable: [item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``), ...facts],
  beta: [item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``), ...facts],
});

const composeCommand =
  'docker compose --env-file /opt/discvault/.env -p discvault -f /opt/discvault/compose.yaml';

const betaComposeCommand =
  'docker compose -p discvault_next_deploy -f /opt/discvault-next/docker-compose.yml';

const betaEnvironmentSetup = String.raw`set -euo pipefail
install -d -m 0700 /opt/discvault-next
cd /opt/discvault-next
curl --fail --location --proto '=https' --tlsv1.2 \
  --output docker-compose.yml \
  https://raw.githubusercontent.com/helmerzNL/DiscVault/release/v26-beta/app/deploy/next/docker-compose.yml
curl --fail --location --proto '=https' --tlsv1.2 \
  --output .env.example \
  https://raw.githubusercontent.com/helmerzNL/DiscVault/release/v26-beta/app/deploy/next/.env.example

umask 077
ENV_FILE=/opt/discvault-next/.env
test ! -e "$ENV_FILE"
ENV_TMP="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
trap 'rm -f "$ENV_TMP"' EXIT
POSTGRES_PASSWORD="$(openssl rand -hex 32)"
JWT_SECRET="$(openssl rand -base64 48)"
awk \
  -v image='ghcr.io/helmerznl/discvault:beta' \
  -v postgres_password="$POSTGRES_PASSWORD" \
  -v jwt_secret="$JWT_SECRET" \
  -v data_dir='/mnt/user/appdata/discvault' \
  -v postgres_dir='/mnt/user/appdata/discvault-next/postgres' '
  /^DISCVAULT_NEXT_IMAGE=/ { print "DISCVAULT_NEXT_IMAGE=" image; next }
  /^POSTGRES_PASSWORD=/ { print "POSTGRES_PASSWORD=" postgres_password; next }
  /^JWT_SECRET=/ { print "JWT_SECRET=" jwt_secret; next }
  /^DISCVAULT_DATA_DIR=/ { print "DISCVAULT_DATA_DIR=" data_dir; next }
  /^DISCVAULT_NEXT_POSTGRES_DATA=/ {
    print "DISCVAULT_NEXT_POSTGRES_DATA=" postgres_dir
    next
  }
  /^LEGACY_AUTH_ENABLED=/ { print "LEGACY_AUTH_ENABLED=true"; next }
  { print }
' .env.example > "$ENV_TMP"
chmod 0600 "$ENV_TMP"
ln "$ENV_TMP" "$ENV_FILE"
rm -f "$ENV_TMP"
trap - EXIT`;

const betaFqdnEnvironment = String.raw`set -euo pipefail
cd /opt/discvault-next
FQDN=discvault.example.com
ENV_FILE=/opt/discvault-next/.env
ENV_TMP="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
trap 'rm -f "$ENV_TMP"' EXIT
awk -v rp_id="$FQDN" -v rp_origin="https://$FQDN" '
  /^RP_ID=/ { print "RP_ID=" rp_id; next }
  /^RP_NAME=/ { print "RP_NAME=DiscVault"; next }
  /^RP_ORIGINS=/ { print "RP_ORIGINS=" rp_origin; next }
  /^LEGACY_AUTH_ENABLED=/ { print "LEGACY_AUTH_ENABLED=true"; next }
  { print }
' "$ENV_FILE" > "$ENV_TMP"
chmod 0600 "$ENV_TMP"
mv "$ENV_TMP" "$ENV_FILE"
trap - EXIT`;

const betaLocalIpEnvironment = String.raw`set -euo pipefail
cd /opt/discvault-next
ENV_FILE=/opt/discvault-next/.env
ENV_TMP="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
trap 'rm -f "$ENV_TMP"' EXIT
awk '
  /^RP_ID=/ { print "RP_ID="; next }
  /^RP_NAME=/ { print "RP_NAME=DiscVault"; next }
  /^RP_ORIGINS=/ { print "RP_ORIGINS="; next }
  /^LEGACY_AUTH_ENABLED=/ { print "LEGACY_AUTH_ENABLED=true"; next }
  { print }
' "$ENV_FILE" > "$ENV_TMP"
chmod 0600 "$ENV_TMP"
mv "$ENV_TMP" "$ENV_FILE"
trap - EXIT`;

const betaValidateAndStart = composeLiteral(String.raw`set -euo pipefail
cd /opt/discvault-next
ENV_FILE=/opt/discvault-next/.env
test "$(stat -c '%a' "$ENV_FILE")" = 600
read_env() { sed -n "s/^$1=//p" "$ENV_FILE"; }

test "$(read_env DISCVAULT_NEXT_IMAGE)" = 'ghcr.io/helmerznl/discvault:beta'
! grep -q ':dev' "$ENV_FILE"
test "$(read_env LEGACY_AUTH_ENABLED)" = true
POSTGRES_PASSWORD_VALUE="$(read_env POSTGRES_PASSWORD)"
JWT_SECRET_VALUE="$(read_env JWT_SECRET)"
test "%{#POSTGRES_PASSWORD_VALUE}" -ge 32
test "$POSTGRES_PASSWORD_VALUE" != 'change-me-to-a-long-random-password'
test "%{#JWT_SECRET_VALUE}" -ge 48
grep -qx 'DISCVAULT_DATA_DIR=/mnt/user/appdata/discvault' "$ENV_FILE"
grep -qx 'DISCVAULT_NEXT_POSTGRES_DATA=/mnt/user/appdata/discvault-next/postgres' "$ENV_FILE"

RP_ID_VALUE="$(read_env RP_ID)"
RP_ORIGINS_VALUE="$(read_env RP_ORIGINS)"
if [ -z "$RP_ID_VALUE" ]; then
  test -z "$RP_ORIGINS_VALUE"
else
  test "$RP_ORIGINS_VALUE" = "https://$RP_ID_VALUE"
fi

docker compose -p discvault_next_deploy config --quiet
docker compose -p discvault_next_deploy pull
docker compose -p discvault_next_deploy up -d
docker compose -p discvault_next_deploy ps
curl --fail http://localhost:6180/api/next/health`);

// Stable uses the same official files from `main`, where every release is promoted.
const stableEnvironmentSetup = betaEnvironmentSetup
  .replaceAll('/release/v26-beta/', '/main/')
  .replace(
    "-v image='ghcr.io/helmerznl/discvault:beta'",
    "-v image='ghcr.io/helmerznl/discvault:latest'",
  );
const stableValidateAndStart = betaValidateAndStart.replace(
  "= 'ghcr.io/helmerznl/discvault:beta'",
  "= 'ghcr.io/helmerznl/discvault:latest'",
);

const backupCommands = String.raw`set -euo pipefail
cd /opt/discvault
install -d -m 0700 /srv/backups
BACKUP_ID="$(date -u +%Y%m%dT%H%M%SZ)"
API_ID="$(docker compose --env-file .env -p discvault -f compose.yaml ps -q next-api)"
IMAGE_ID="$(docker inspect "$API_ID" --format '{{.Image}}')"
PREVIOUS_IMAGE="$(docker image inspect "$IMAGE_ID" --format '{{index .RepoDigests 0}}')"
test -n "$PREVIOUS_IMAGE"
printf 'BACKUP_ID=%s\nPREVIOUS_IMAGE=%s\n' "$BACKUP_ID" "$PREVIOUS_IMAGE" \
  > "/srv/backups/discvault-$BACKUP_ID.env"
chmod 0600 "/srv/backups/discvault-$BACKUP_ID.env"
docker compose --env-file .env -p discvault -f compose.yaml stop next-worker next-mcp next-api
docker compose --env-file .env -p discvault -f compose.yaml exec -T postgres \
  sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  > "/srv/backups/discvault-$BACKUP_ID.dump"
tar --acls --xattrs -C /srv -czf \
  "/srv/backups/discvault-data-$BACKUP_ID.tgz" discvault
docker compose --env-file .env -p discvault -f compose.yaml start next-api
curl --fail http://localhost:6080/api/next/health
docker compose --env-file .env -p discvault -f compose.yaml start next-worker next-mcp
test -s "/srv/backups/discvault-$BACKUP_ID.dump"
gzip -t "/srv/backups/discvault-data-$BACKUP_ID.tgz"`;

const restoreCommands = String.raw`set -euo pipefail
BACKUP_ID=20260714T180000Z
cd /opt/discvault
. "/srv/backups/discvault-$BACKUP_ID.env"
test -n "$PREVIOUS_IMAGE"
export DISCVAULT_IMAGE="$PREVIOUS_IMAGE"
docker pull "$DISCVAULT_IMAGE"
ENV_FILE=/opt/discvault/.env
ENV_TMP="$(mktemp "$ENV_FILE.restore.XXXXXX")"
trap 'rm -f "$ENV_TMP"' EXIT
awk -v image="$DISCVAULT_IMAGE" '
  /^DISCVAULT_IMAGE=/ { print "DISCVAULT_IMAGE=" image; found=1; next }
  { print }
  END { if (!found) exit 42 }
' "$ENV_FILE" > "$ENV_TMP"
chmod 0600 "$ENV_TMP"
docker compose --env-file .env -p discvault -f compose.yaml stop next-worker next-mcp next-api
mv /srv/discvault "/srv/discvault.failed-$(date -u +%Y%m%dT%H%M%SZ)"
tar --acls --xattrs -C /srv -xzf \
  "/srv/backups/discvault-data-$BACKUP_ID.tgz"
docker compose --env-file .env -p discvault -f compose.yaml up -d postgres
docker compose --env-file .env -p discvault -f compose.yaml exec -T postgres \
  sh -c 'dropdb --if-exists --force -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose --env-file .env -p discvault -f compose.yaml exec -T postgres \
  sh -c 'createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose --env-file .env -p discvault -f compose.yaml exec -T postgres \
  sh -c 'pg_restore --exit-on-error --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < "/srv/backups/discvault-$BACKUP_ID.dump"
docker compose --env-file .env -p discvault -f compose.yaml up -d --force-recreate next-api
curl --fail http://localhost:6080/api/next/health
docker compose --env-file .env -p discvault -f compose.yaml \
  up -d --force-recreate next-worker next-mcp
docker compose --env-file .env -p discvault -f compose.yaml ps
mv "$ENV_TMP" "$ENV_FILE"
trap - EXIT`;

export const procedures = {
  'start/index': {
    markers: ['`/install/`', '`/pwa/`', '`/ios/`', '`/android/`'],
    prerequisites: [
      item('Docker Engine `24+`'),
      item('iOS/iPadOS `17+`'),
      item('Android API `26+`'),
    ],
    channels: releaseChannels(item('PostgreSQL + `/data`', 'same DiscVault topology')),
    steps: [
      step('choose', route('install/index'), 'Docker Compose', 'DiscVault'),
      step('choose', route('pwa/index'), 'HTTPS', 'PWA'),
      step('choose', route('ios/index'), 'iOS/iPadOS `17+`', 'SwiftData'),
      step('choose', route('android/index'), 'Android API `26+`', 'Room'),
    ],
    blocks: [
      routes(
        ['install/index', 'DiscVault · PostgreSQL · HTTPS'],
        ['pwa/index', 'PWA · browser'],
        ['ios/index', 'iOS/iPadOS 17+ · SwiftData'],
        ['android/index', 'Android API 26+ · Room'],
      ),
    ],
    outcomes: [item(term('selectedChannel')), item('server / PWA / iOS / Android')],
    safety: [item(term('dataRemains'), 'route selection')],
  },
  'start/requirements': {
    markers: ['Docker Engine `24+`', 'Docker Compose `v2`', 'PostgreSQL `17`', 'HTTPS'],
    prerequisites: [item('host shell'), item(term('writableStorage')), item('DNS + TLS')],
    channels: releaseChannels(item('Docker Compose `v2`', 'PostgreSQL `17`', 'persistent `/data`')),
    steps: [
      step('inspect', 'Docker Engine `≥24`', 'Docker Compose `v2`'),
      step('inspect', 'RAM `≥2 GB`', term('writableStorage')),
      step('configure', 'DNS', 'TLS', 'HTTPS', '`RP_ID`', '`RP_ORIGINS`'),
      step('record', 'host', 'browser', term('selectedChannel')),
    ],
    blocks: [
      code(
        'both',
        `docker version --format '{{.Server.Version}}'
docker compose version
curl --version`,
      ),
    ],
    outcomes: [item('Docker Engine `≥24`'), item('Docker Compose `v2`'), item('HTTPS DNS')],
    safety: [item(term('readOnlyRecovery'))],
  },
  'install/index': {
    markers: [
      '`:latest`',
      '`:beta`',
      '`:legacy`',
      '`DISCVAULT_IMAGE`',
      'PostgreSQL + `/data`',
      '`/update/migration/`',
    ],
    prerequisites: [item('Docker Engine `24+`'), item('Docker Compose `v2`')],
    channels: releaseChannels(
      item('select the procedure whose channel metadata matches the running image'),
      item('PostgreSQL `17` + persistent `/data`'),
    ),
    steps: [
      step(
        'choose',
        route('install/docker-compose'),
        'official DiscVault Compose files · stable `main` · beta `release/v26-beta`',
      ),
      step('choose', route('install/docker-run'), 'advanced stable or beta equivalent'),
      step('choose', route('install/unraid'), 'Unraid Community Applications · DiscVault launcher'),
      step(
        'choose',
        route('install/home-assistant'),
        'Home Assistant app · PostgreSQL 17 built in',
      ),
      step('choose', term('legacyChannelChoice')),
      step('preserve', term('legacyTopologyBoundary')),
      step('open', route('update/migration'), 'existing data → DiscVault'),
      step('record', '`DISCVAULT_IMAGE`', 'image digest', term('matchingBackupIfExisting')),
    ],
    blocks: [
      routes(
        [
          'install/docker-compose',
          'DiscVault stable and beta · official `app/deploy/next` files · `DISCVAULT_NEXT_IMAGE`',
        ],
        ['install/docker-run', 'DiscVault · Docker run · PostgreSQL + `/data` · `DATABASE_URL`'],
        ['install/storage-postgresql', 'DiscVault · PostgreSQL + `/data`'],
        ['install/unraid', 'DiscVault · Unraid Community Applications · `discvault-launcher`'],
        ['install/home-assistant', 'DiscVault · Home Assistant app · PostgreSQL 17 + `/data`'],
        ['update/migration', 'previous generation → DiscVault · guarded import'],
      ),
    ],
    outcomes: [
      item(term('selectedChannel')),
      item('PostgreSQL + `/data`', 'both DiscVault channels'),
      item(term('legacyTopologyBoundary')),
    ],
    safety: [
      item(term('legacyUpdateFlow')),
      item(term('legacyFrozen')),
      item(term('matchingBackupIfExisting')),
      item(term('releaseNotes')),
    ],
  },
  'install/docker-run': {
    markers: ['`DATABASE_URL`', '`discvault-postgres`', '`6080:5000`', '`/api/next/health`'],
    prerequisites: [
      item('Docker Engine `24+`'),
      item('OpenSSL'),
      item('advanced container operations'),
    ],
    channels: releaseChannels(
      item('PostgreSQL + API + worker + MCP'),
      item('host `6080` → API container `5000`'),
    ),
    steps: [
      step('record', '`DISCVAULT_IMAGE`', '`:latest` / `:beta`'),
      step('create', 'private `--env-file`', '`DATABASE_URL`', term('permission600')),
      step('start', '`discvault-postgres` → `discvault-api` → worker + MCP'),
      step('verify', '`6080:5000`', '`GET /api/next/health`', 'all four containers'),
    ],
    blocks: [
      code('stable', `export DISCVAULT_IMAGE=${imageChannels.stable.image}`),
      code('beta', `export DISCVAULT_IMAGE=${imageChannels.beta.image}`),
      code(
        'both',
        String.raw`set -euo pipefail
test -n "$DISCVAULT_IMAGE"
case "$DISCVAULT_IMAGE" in
  ghcr.io/helmerznl/discvault:latest|ghcr.io/helmerznl/discvault:beta) ;;
  *) printf '%s\n' "$DISCVAULT_IMAGE" >&2; exit 64 ;;
esac
install -d -m 0700 /opt/discvault
install -d -m 0750 /srv/discvault
install -d -o 70 -g 70 -m 0700 /srv/discvault-postgres
umask 077
ENV_FILE=/opt/discvault/docker-run.env
test ! -e "$ENV_FILE"
ENV_TMP="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
trap 'rm -f "$ENV_TMP"' EXIT
POSTGRES_PASSWORD="$(openssl rand -hex 32)"
JWT_SECRET="$(openssl rand -hex 32)"
printf '%s\n' \
  'POSTGRES_DB=discvault' \
  'POSTGRES_USER=discvault' \
  "POSTGRES_PASSWORD=$POSTGRES_PASSWORD" \
  "DATABASE_URL=postgresql://discvault:$POSTGRES_PASSWORD@discvault-postgres:5432/discvault" \
  "JWT_SECRET=$JWT_SECRET" \
  'TZ=Europe/Amsterdam' \
  'RP_ID=localhost' \
  'RP_NAME=DiscVault' \
  'RP_ORIGINS=http://localhost:6080' \
  'DISCVAULT_DATA_DIR=/data' \
  'DISCVAULT_PLUGIN_INSTALL_DIR=/data/plugins' \
  'DISCVAULT_WORKER_ID=worker-1' \
  'DISCVAULT_WORKER_POLL_INTERVAL=2' \
  'DISCVAULT_API=http://discvault-api:5000' > "$ENV_TMP"
chmod 0600 "$ENV_TMP"
ln "$ENV_TMP" "$ENV_FILE"
rm -f "$ENV_TMP"
trap - EXIT
docker network inspect discvault >/dev/null 2>&1 || docker network create discvault
docker run -d --name discvault-postgres --restart unless-stopped \
  --network discvault --env-file "$ENV_FILE" \
  --health-cmd 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  --health-interval 10s --health-timeout 5s --health-retries 10 \
  -v /srv/discvault-postgres:/var/lib/postgresql/data postgres:17-alpine
until [ "$(docker inspect discvault-postgres --format '{{.State.Health.Status}}')" = healthy ]; do
  sleep 2
done
docker run -d --name discvault-api --restart unless-stopped \
  --network discvault --env-file "$ENV_FILE" -w /opt/discvault/backend \
  -p 6080:5000 -v /srv/discvault:/data "$DISCVAULT_IMAGE" \
  sh -c 'python next_database.py migrate && exec gunicorn --bind 0.0.0.0:5000 --workers 2 --timeout 180 next_app:app'
until curl --fail http://localhost:6080/api/next/health; do sleep 2; done
docker run -d --name discvault-worker --restart unless-stopped \
  --network discvault --env-file "$ENV_FILE" -w /opt/discvault/backend \
  -v /srv/discvault:/data "$DISCVAULT_IMAGE" python next_worker.py work
docker run -d --name discvault-mcp --restart unless-stopped \
  --network discvault --env-file "$ENV_FILE" -w /opt/discvault/mcp-server \
  -p 6090:6090 "$DISCVAULT_IMAGE" \
  python server.py --http --host 0.0.0.0 --port 6090
docker ps --filter 'name=discvault-'`,
      ),
    ],
    outcomes: [item('HTTP `2xx`', '`/api/next/health`'), item('four DiscVault containers')],
    safety: [
      item('Docker Compose', 'recommended operational route'),
      item(term('matchingBackup'), 'PostgreSQL + `/data`'),
    ],
  },
  'install/docker-compose': {
    markers: [
      '`main`',
      '`release/v26-beta`',
      '`app/deploy/next/docker-compose.yml`',
      '`app/deploy/next/.env.example`',
      '`DISCVAULT_NEXT_IMAGE`',
      '`ghcr.io/helmerznl/discvault:latest`',
      '`ghcr.io/helmerznl/discvault:beta`',
      '`6180:5000`',
      '`LEGACY_AUTH_ENABLED=true`',
    ],
    prerequisites: [item('Docker Compose `v2`'), item('OpenSSL'), item(term('writableStorage'))],
    channels: {
      stable: [
        item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``),
        item('official files from `main`'),
        item('Compose project `discvault_next_deploy`'),
        item('host `6180` → API container `5000`'),
      ],
      beta: [
        item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``),
        item('official files from `release/v26-beta`'),
        item('Compose project `discvault_next_deploy`'),
        item('host `6180` → API container `5000`'),
      ],
    },
    steps: [
      step(
        'install',
        '`docker-compose.yml`',
        '`.env.example`',
        'stable `main`',
        'beta `release/v26-beta`',
      ),
      step('create', '`/opt/discvault-next/.env`', term('permission600'), 'random secrets'),
      step('choose', term('legacyFqdnRoute'), term('legacyLocalIpRoute')),
      step('verify', '`DISCVAULT_NEXT_IMAGE`', '`:latest` / `:beta`', 'no `:dev`'),
      step('run', '`docker compose -p discvault_next_deploy config --quiet`', 'pull', 'up'),
      step('test', '`GET http://localhost:6180/api/next/health`'),
    ],
    blocks: [
      code('stable', stableEnvironmentSetup),
      code('beta', betaEnvironmentSetup),
      code('both', betaFqdnEnvironment),
      code('both', betaLocalIpEnvironment),
      code('stable', stableValidateAndStart),
      code('beta', betaValidateAndStart),
    ],
    outcomes: [
      item('`postgres`', '`next-api`', '`next-worker`', '`next-mcp`'),
      item('host `6180` → API container `5000`'),
      item('HTTP `2xx`', '`/api/next/health`'),
    ],
    safety: [
      item(term('betaEnvDevWarning')),
      item(term('keepSecretsStable'), '`JWT_SECRET`', '`POSTGRES_PASSWORD`'),
      item(term('separateDataStores')),
    ],
  },
  'install/unraid': {
    markers: [
      'Community Applications',
      '`ghcr.io/helmerznl/discvault-launcher:latest`',
      '`/var/run/docker.sock`',
      '`/api/next/health`',
    ],
    prerequisites: [
      item('Unraid `6.12+`'),
      item(term('unraidCaPlugin')),
      item(term('passkeyDomain')),
    ],
    channels: {
      stable: [
        item('DiscVault', '`ghcr.io/helmerznl/discvault-launcher:latest`'),
        item('`6080`', '`/mnt/user/appdata/discvault`', '`discvault_stack`'),
      ],
      beta: [
        item('DiscVault (beta)', '`ghcr.io/helmerznl/discvault-launcher:beta`'),
        item('`6081`', '`/mnt/user/appdata/discvault-beta`', '`discvault_beta_stack`'),
      ],
    },
    steps: [
      step('open', term('unraidStoreStep')),
      step('configure', term('unraidFolders'), '`TZ`'),
      step(
        'configure',
        '`RP_ID`',
        '`RP_ORIGINS`',
        term('passkeyDomain'),
        '`LEGACY_AUTH_ENABLED=true`',
      ),
      step('start', term('unraidFirstStart'), term('unraidSocket')),
      step('verify', '`/api/next/health`', term('ownerOnboarding')),
      step('configure', term('unraidUpdates'), '`DISCVAULT_CHANNEL=manual`', '`DISCVAULT_IMAGE`'),
    ],
    blocks: [
      code(
        'stable',
        `Repository                         ghcr.io/helmerznl/discvault-launcher:latest
Web UI port                        6080
App data (/data)                   /mnt/user/appdata/discvault
DISCVAULT_DATA_DIR_HOST            /mnt/user/appdata/discvault
DISCVAULT_POSTGRES_DATA_DIR_HOST   /mnt/user/appdata/discvault-postgres
Launcher config (/config)          /mnt/user/appdata/discvault-launcher
Docker socket                      /var/run/docker.sock
DISCVAULT_CHANNEL                  latest
TZ                                 Europe/Amsterdam
RP_ID                              discvault.example.com
RP_ORIGINS                         https://discvault.example.com
LEGACY_AUTH_ENABLED                false`,
        'text',
      ),
      code(
        'beta',
        `Repository                         ghcr.io/helmerznl/discvault-launcher:beta
Web UI port                        6081
App data (/data)                   /mnt/user/appdata/discvault-beta
DISCVAULT_DATA_DIR_HOST            /mnt/user/appdata/discvault-beta
DISCVAULT_POSTGRES_DATA_DIR_HOST   /mnt/user/appdata/discvault-beta-postgres
Launcher config (/config)          /mnt/user/appdata/discvault-beta-launcher
Docker socket                      /var/run/docker.sock
DISCVAULT_CHANNEL                  beta
DISCVAULT_PROJECT_NAME             discvault_beta_stack
DISCVAULT_NETWORK                  discvault-beta-stack`,
        'text',
      ),
      code(
        'both',
        `curl --fail http://<unraid-server>:6080/api/next/health
# Roll back: Release channel = manual, DiscVault image = v26.10.17`,
      ),
    ],
    outcomes: [
      item(term('ownerOnboarding')),
      item('`/api/next/health`', 'HTTP `200`', '`"status": "ok"`'),
    ],
    safety: [
      item(term('separateBetaData')),
      item(term('unraidSocket')),
      item(term('moveBetweenInstalls')),
      item(term('unraidNoOidc')),
    ],
  },
  'install/home-assistant': {
    markers: ['`6180`', '`/api/next/health`', '`rp_id`', '`password_login`', '`secrets.json`'],
    prerequisites: [
      item('Home Assistant OS / Supervised', '`amd64` / `aarch64`'),
      item(term('passkeyDomain')),
      item(term('haNoIngress')),
    ],
    channels: {
      stable: [item('DiscVault', '`6180`'), item('PostgreSQL 17', '`/data`')],
      beta: [item('DiscVault (beta)', '`6181`'), item('PostgreSQL 17', '`/data`')],
    },
    steps: [
      step('open', term('haRepository')),
      step('install', term('haInstallStep')),
      step('configure', term('haRpId'), '`rp_origins`', '`trusted_proxies`'),
      step('configure', term('haPasswordLogin')),
      step('configure', term('haOidc'), '`/api/next/auth/oidc/callback`'),
      step('start', term('ownerOnboarding')),
      step('verify', '`/api/next/health`', term('haMcp')),
    ],
    blocks: [
      code(
        'both',
        `rp_id: discvault.example.com
rp_origins: https://discvault.example.com
rp_name: DiscVault
password_login: false
trusted_proxies: private
block_crawlers: true`,
        'yaml',
      ),
      code('both', `curl --fail http://<home-assistant>:6180/api/next/health   # beta: 6181`),
    ],
    outcomes: [
      item(term('ownerOnboarding')),
      item(term('haMcp')),
      item('`/api/next/health`', 'HTTP `200`', '`"status": "ok"`'),
    ],
    safety: [
      item(term('haColdBackup')),
      item(term('haSecrets')),
      item(term('separateBetaData')),
      item(term('moveBetweenInstalls')),
      item(term('haUpdates')),
    ],
  },
  'install/storage-postgresql': {
    markers: ['`DISCVAULT_POSTGRES_DATA`', '`DISCVAULT_DATA_DIR`', '`postgres`', '`next-api`'],
    prerequisites: [
      item('running DiscVault Compose stack'),
      item(term('backupOutsideData')),
      item('PostgreSQL `17`'),
    ],
    channels: releaseChannels(
      item('PostgreSQL stores application records'),
      item('`/data` stores media, profiles, plugins, and file assets'),
    ),
    steps: [
      step('inspect', '`DISCVAULT_POSTGRES_DATA`', '`/var/lib/postgresql/data`'),
      step('inspect', '`DISCVAULT_DATA_DIR`', '`/data`'),
      step('verify', '`postgres`', '`healthy`', '`next-api`'),
      step('record', term('sameBackupWindow'), 'restore rehearsal'),
    ],
    blocks: [
      code(
        'both',
        `${composeCommand} ps
${composeCommand} exec -T postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker inspect discvault-next-api-1 --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'`,
      ),
    ],
    outcomes: [
      item('PostgreSQL', '`healthy`'),
      item('persistent `/data`'),
      item(term('matchingBackup')),
    ],
    safety: [item(term('separateDataStores')), item(term('backupOutsideData'))],
  },
  'install/reverse-proxy-passkeys': {
    markers: [
      'FQDN',
      '`RP_ORIGINS`',
      '`RP_ID`',
      'OIDC',
      '`/api/next/auth/oidc/callback`',
      '`LEGACY_AUTH_ENABLED`',
      '`/install/legacy-authentication/`',
      '`/api/next/health`',
      'localhost',
    ],
    prerequisites: [
      item('running deployment'),
      item('browser access'),
      item('authentication route'),
    ],
    notices: [
      {
        heading: term('legacyAuthFallbackHeading'),
        label: term('availableBetaLabel'),
        paragraphs: [term('legacyAuthFallbackSummary'), term('legacyAuthFallbackStatus')],
      },
    ],
    channels: {
      stable: [
        item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``),
        item(
          'Passkeys',
          '`RP_ID` + `RP_ORIGINS`',
          'proxy host port `6180` (Compose) or `6080` (Docker run)',
        ),
        item(term('fqdnSecureContext')),
        item('OIDC', '`/api/next/auth/oidc/callback`', route('configure/oidc')),
        item('Legacy Authentication', '`LEGACY_AUTH_ENABLED=true`', 'direct local IP fallback'),
      ],
      beta: [
        item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``),
        item('Passkeys', '`RP_ID` + `RP_ORIGINS`', 'proxy host port `6180`'),
        item('OIDC', '`/api/next/auth/oidc/callback`', route('configure/oidc')),
        item('Legacy Authentication', '`LEGACY_AUTH_ENABLED=true`', 'direct local IP fallback'),
      ],
    },
    steps: [
      step('choose', 'stable FQDN + Passkeys', term('fqdnSecureContext')),
      step('choose', route('install/legacy-authentication'), term('legacyLocalIpRoute')),
      step('configure', '`RP_ID`', 'hostname only'),
      step('configure', '`RP_ORIGINS`', 'exact public HTTPS origin'),
      step('configure', route('configure/oidc'), '`/api/next/auth/oidc/callback`'),
      step('configure', 'proxy upstream', 'Docker Compose `6180` / Docker run `6080`'),
      step('test', '`GET /api/next/health`', 'passkey registration', 'same origin'),
      step('record', term('fqdnChange')),
    ],
    blocks: [
      code(
        'stable',
        `RP_ID=discvault.example.com
RP_NAME=DiscVault
RP_ORIGINS=https://discvault.example.com
curl --fail https://discvault.example.com/api/next/health`,
        'text',
      ),
      code(
        'beta',
        `RP_ID=discvault.example.com
RP_NAME=DiscVault
RP_ORIGINS=https://discvault.example.com
LEGACY_AUTH_ENABLED=true
curl --fail http://localhost:6180/api/next/health`,
        'text',
      ),
    ],
    outcomes: [
      item('HTTPS health', 'HTTP `2xx`'),
      item('passkey', '`RP_ID` + public origin'),
      item('OIDC', '`/api/next/auth/oidc/callback`'),
      item(term('fqdnValues')),
    ],
    safety: [
      item(term('fqdnChange')),
      item(term('legacyLocalMfaException')),
      item(term('proxyRecovery')),
    ],
  },
  'install/legacy-authentication': {
    markers: [
      'Legacy Authentication',
      '`LEGACY_AUTH_ENABLED=true`',
      '`RP_ID=`',
      '`RP_ORIGINS=`',
      'TOTP',
      'Argon2id',
      '`15`',
      '`/api/next/auth/status`',
    ],
    prerequisites: [
      item(term('legacyAuthFallbackSummary')),
      item(term('ownerAccess'), term('legacyFreshOwner')),
      item('TOTP', term('legacyRecoveryModel')),
    ],
    notices: [
      {
        heading: term('legacyAuthFallbackHeading'),
        label: term('availableBetaLabel'),
        paragraphs: [term('legacyLocalMfaException')],
      },
    ],
    channels: {
      stable: [
        item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``),
        item('optional username + password + TOTP capability'),
        item('Passkeys remain preferred when a valid FQDN and trusted HTTPS are available'),
      ],
      beta: [
        item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``),
        item('optional username + password + TOTP capability'),
        item('Passkeys remain preferred when a valid FQDN and trusted HTTPS are available'),
      ],
    },
    steps: [
      step('configure', '`LEGACY_AUTH_ENABLED=true`', term('legacyFqdnRoute')),
      step('configure', '`RP_ID=`', '`RP_ORIGINS=`', term('legacyLocalIpRoute')),
      step('choose', term('legacyFreshOwner'), term('legacyExistingInstall')),
      step('create', term('legacySecurityModel'), 'TOTP', term('legacyRecoveryModel')),
      step('configure', term('legacyUserAdministration')),
      step('test', term('legacyAuthFallbackSummary'), '`GET /api/next/auth/status`'),
      step('record', term('legacyRecoveryModel')),
    ],
    blocks: [
      code(
        'both',
        `RP_ID=discvault.example.com
RP_NAME=DiscVault
RP_ORIGINS=https://discvault.example.com
LEGACY_AUTH_ENABLED=true`,
        'text',
      ),
      code(
        'both',
        `RP_ID=
RP_NAME=DiscVault
RP_ORIGINS=
LEGACY_AUTH_ENABLED=true`,
        'text',
      ),
      code(
        'both',
        `curl --fail http://localhost:6180/api/next/health
curl --fail http://localhost:6180/api/next/auth/status`,
      ),
    ],
    outcomes: [
      item(term('legacyAuthFallbackSummary')),
      item('TOTP', term('legacyRecoveryModel')),
      item(term('legacySecurityModel')),
    ],
    safety: [
      item(term('legacySecurityModel')),
      item(term('legacyRecoveryModel')),
      item(term('legacyDisableBoundary')),
    ],
  },
  'install/first-start-health': {
    markers: [
      '`/api/next/health`',
      '`/api/next/auth/status`',
      '`6080:5000`',
      '`6180:5000`',
      'WebAuthn',
      'Legacy Authentication',
    ],
    prerequisites: [item('running DiscVault deployment'), item('browser', 'configured origin')],
    channels: {
      stable: [
        item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``),
        item('Passkey first-owner flow', 'host `6080` → internal API `5000`'),
      ],
      beta: [
        item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``),
        item('Passkey or Legacy Authentication first-owner flow'),
        item('host `6180` → internal API `5000`'),
      ],
    },
    steps: [
      step('inspect', 'Compose status', '`postgres` health', 'startup logs'),
      step('verify', '`GET /api/next/health`', 'HTTP `2xx`'),
      step('choose', 'Passkey owner', route('install/legacy-authentication')),
      step('open', 'configured origin', 'first Owner'),
      step('verify', 'Owner', '`GET /api/next/auth/status`', 'WebAuthn or password + TOTP'),
    ],
    blocks: [
      code(
        'stable',
        `${composeCommand} ps
${composeCommand} logs --tail=100 next-api next-worker next-mcp postgres
curl --fail http://localhost:6080/api/next/health
curl --fail http://localhost:6080/api/next/auth/status`,
      ),
      code(
        'beta',
        `${betaComposeCommand} ps
${betaComposeCommand} logs --tail=100 next-api next-worker next-mcp postgres
curl --fail http://localhost:6180/api/next/health
curl --fail http://localhost:6180/api/next/auth/status`,
      ),
    ],
    outcomes: [item(term('ownerAccepted'))],
    safety: [item(term('redactedLogs')), item(term('matchingBackup'))],
  },
  'update/index': {
    markers: [
      '`/update/backup/`',
      '`/update/restore/`',
      '`/update/update/`',
      '`/update/rollback/`',
    ],
    prerequisites: [item(term('matchingBackup')), item(term('releaseNotes'))],
    channels: releaseChannels(item('one DiscVault backup/update/restore topology')),
    steps: [
      step('backup', route('update/backup'), term('matchingBackup')),
      step('test', route('update/restore'), 'restore rehearsal'),
      step('run', route('update/update'), '`DISCVAULT_IMAGE`'),
      step('preserve', route('update/rollback'), 'previous image + matching data'),
    ],
    blocks: [
      routes(
        ['update/backup', '1 · PostgreSQL + filesystem backup'],
        ['update/restore', '2 · matched restore rehearsal'],
        ['update/update', '3 · image-variable update'],
        ['update/rollback', '4 · image + matched data rollback'],
      ),
    ],
    outcomes: [item(term('backupAccepted')), item(term('updateAccepted'))],
    safety: [item(term('matchingBackup')), item('`PREVIOUS_IMAGE`', '`@sha256:`')],
  },
  'update/backup': {
    markers: ['`pg_dump -Fc`', '`DISCVAULT_DATA_DIR`', '`PREVIOUS_IMAGE`', '`next-api`'],
    prerequisites: [item(term('backupOutsideData')), item(term('writableStorage'))],
    channels: releaseChannels(item(term('sameBackupWindow')), item('PostgreSQL + `/data`')),
    steps: [
      step('record', '`PREVIOUS_IMAGE`', 'immutable `sha256` digest'),
      step('stop', '`next-api` + `next-worker` + `next-mcp` writers'),
      step('backup', '`pg_dump -Fc` + filesystem archive'),
      step('start', '`next-api` → health → worker + MCP', 'validate both files'),
    ],
    blocks: [code('both', backupCommands)],
    outcomes: [item(term('backupAccepted'))],
    safety: [
      item(term('backupFailure')),
      item(term('sameBackupWindow')),
      item(term('scheduledBackup')),
    ],
  },
  'update/restore': {
    markers: ['`pg_restore --exit-on-error`', '`discvault.failed-`', '`next-worker`', '`next-api`'],
    prerequisites: [
      item(term('matchingBackup')),
      item(term('maintenanceWindow')),
      item('`PREVIOUS_IMAGE`', term('privateRuntimeFile')),
    ],
    channels: releaseChannels(item(term('sameBackupWindow')), item(term('dataBeforeImage'))),
    steps: [
      step('stop', '`next-api` + `next-worker` + `next-mcp`'),
      step('restore', '`/data` archive', 'before image startup'),
      step('restore', 'PostgreSQL', '`pg_restore --exit-on-error`'),
      step('start', '`next-api` → `GET /api/next/health` → `next-worker` + `next-mcp`'),
    ],
    blocks: [code('both', restoreCommands)],
    outcomes: [item(term('matchedDataResult')), item('same procedure', '`:latest` / `:beta`')],
    safety: [item(term('restoreFailureStopsStartup'))],
  },
  'update/update': {
    markers: [
      '`:latest`',
      '`:beta`',
      '`:legacy`',
      '`DISCVAULT_IMAGE`',
      '`--force-recreate`',
      '`/update/migration/`',
    ],
    prerequisites: [item(term('matchingBackup')), item(term('releaseNotes'))],
    channels: releaseChannels(
      item('change only `DISCVAULT_IMAGE` in the same Compose deployment'),
      item('same PostgreSQL + `/data` topology', term('releaseNotes'), term('matchingBackup')),
    ),
    steps: [
      step('inspect', term('legacyChannelChoice')),
      step('backup', term('matchingBackup'), 'before pull or recreate'),
      step('choose', term('legacyUpdateFlow')),
      step('open', route('update/migration'), 'when moving to DiscVault'),
      step('preserve', term('legacyTopologyBoundary')),
      step('verify', '`DiscVault`', 'backup manifest', '`PREVIOUS_IMAGE=@sha256:…`'),
      step('choose', '`DiscVault`', '`DISCVAULT_IMAGE`', '`:latest` / `:beta`'),
      step('run', '`DiscVault`', 'Compose pull + `--force-recreate`', 'without deleting data'),
      step('compare', '`DiscVault`', term('updateAccepted')),
    ],
    blocks: [
      code('stable', `export DISCVAULT_IMAGE=${imageChannels.stable.image}`),
      code('beta', `export DISCVAULT_IMAGE=${imageChannels.beta.image}`),
      code(
        'both',
        String.raw`set -euo pipefail
test -n "$DISCVAULT_IMAGE"
case "$DISCVAULT_IMAGE" in
  ghcr.io/helmerznl/discvault:latest|ghcr.io/helmerznl/discvault:beta) ;;
  *) printf '%s\n' "$DISCVAULT_IMAGE" >&2; exit 64 ;;
esac
cd /opt/discvault
ENV_FILE=/opt/discvault/.env
ENV_TMP="$(mktemp "$ENV_FILE.update.XXXXXX")"
trap 'rm -f "$ENV_TMP"' EXIT
awk -v image="$DISCVAULT_IMAGE" '
  /^DISCVAULT_IMAGE=/ { print "DISCVAULT_IMAGE=" image; found=1; next }
  { print }
  END { if (!found) exit 42 }
' "$ENV_FILE" > "$ENV_TMP"
chmod 0600 "$ENV_TMP"
docker compose --env-file "$ENV_TMP" -p discvault -f compose.yaml config --quiet
docker compose --env-file "$ENV_TMP" -p discvault -f compose.yaml pull next-api next-worker next-mcp
docker compose --env-file "$ENV_TMP" -p discvault -f compose.yaml up -d --force-recreate
docker compose --env-file "$ENV_TMP" -p discvault -f compose.yaml ps
curl --fail http://localhost:6080/api/next/health
mv "$ENV_TMP" "$ENV_FILE"
trap - EXIT`,
      ),
    ],
    outcomes: [
      item(term('updateAccepted')),
      item(term('pluginVersionsAfterUpdate')),
      item(term('legacyTopologyBoundary')),
    ],
    safety: [
      item(term('legacyFrozen')),
      item(route('update/rollback'), term('matchingBackup')),
      item(term('releaseNotes')),
    ],
  },
  'update/rollback': {
    markers: [
      '`PREVIOUS_IMAGE`',
      '`pg_restore --exit-on-error`',
      '`discvault.failed-`',
      '`DISCVAULT_IMAGE`',
    ],
    prerequisites: [item(term('matchingBackup')), item('recorded immutable `PREVIOUS_IMAGE`')],
    channels: releaseChannels(item(term('dataBeforeImage')), item('PostgreSQL + `/data`')),
    steps: [
      step('stop', '`next-api` + `next-worker` + `next-mcp`'),
      step('restore', 'matching `/data` archive'),
      step('restore', 'matching PostgreSQL dump', '`pg_restore --exit-on-error`'),
      step('start', '`PREVIOUS_IMAGE` → API health → worker + MCP'),
    ],
    blocks: [code('both', restoreCommands)],
    outcomes: [
      item('`PREVIOUS_IMAGE`', '`@sha256:`'),
      item(term('dataBeforeImage')),
      item(term('matchedDataResult')),
    ],
    safety: [item(term('restoreFailureStopsStartup'))],
  },
  'update/migration': {
    markers: [
      '`/migration/readiness`',
      '`ready_for_confirmation`',
      '`/data/discvault.db`',
      'legacy SQLite source',
    ],
    prerequisites: [
      item(term('legacyMigrationSource'), '`/data/discvault.db`', 'source backup'),
      item(term('sameBackupWindow')),
      item(term('ownerAccess')),
    ],
    channels: releaseChannels(
      item('DiscVault migration assistant'),
      item(term('legacyMigrationSource'), 'SQLite → PostgreSQL'),
    ),
    steps: [
      step('backup', term('legacyMigrationSource'), term('sameBackupWindow'), 'before import'),
      step('inspect', '`/api/next/migration/readiness`', '`ready_for_confirmation`'),
      step('run', 'one migration job', '`POST /api/next/migration/start`'),
      step('compare', term('migrationAccepted')),
    ],
    blocks: [
      code(
        'both',
        `curl --fail http://localhost:6080/api/next/migration/readiness
curl --fail http://localhost:6080/api/next/migration/status
curl --fail -X POST http://localhost:6080/api/next/migration/start \\
  -H 'Content-Type: application/json' -d '{}'
curl --fail http://localhost:6080/api/next/migration/status`,
      ),
    ],
    outcomes: [item(term('migrationAccepted'))],
    safety: [item(term('migrationRecovery'))],
  },
  'configure/index': {
    markers: [
      '`/configure/environment/`',
      '`/configure/auth-rbac/`',
      '`/configure/oidc/`',
      '`/install/legacy-authentication/`',
      '`/configure/plugins-metadata/`',
    ],
    prerequisites: [item(term('ownerAccess')), item('configuration backup')],
    channels: releaseChannels(item('same DiscVault environment, RBAC, and plugin interfaces')),
    steps: [
      step('choose', route('configure/environment'), 'official runtime assignments'),
      step('choose', route('configure/auth-rbac'), 'Passkeys + Legacy Authentication + RBAC'),
      step('choose', route('configure/oidc'), 'OIDC + Pocket ID'),
      step('choose', route('install/legacy-authentication'), 'password onboarding and recovery'),
      step('choose', route('configure/plugins-metadata'), 'provider registry'),
      step('record', 'one subsystem change', 'previous value', 'acceptance result'),
    ],
    blocks: [
      routes(
        ['configure/environment', 'DiscVault · official `.env.example` · secrets'],
        [
          'configure/auth-rbac',
          'DiscVault · Passkeys · Legacy Authentication · OIDC · invites · RBAC',
        ],
        ['configure/oidc', 'DiscVault · OIDC · Pocket ID · account linking'],
        ['install/legacy-authentication', 'DiscVault · password + TOTP · recovery'],
        ['configure/plugins-metadata', 'DiscVault · plugins · metadata'],
      ),
    ],
    outcomes: [
      item('focused procedure', term('selectedChannel')),
      item('one subsystem per change'),
    ],
    safety: [item(term('oneChangeRecovery'))],
  },
  'configure/environment': {
    markers: [
      '`/opt/discvault-next/.env`',
      '`DISCVAULT_NEXT_IMAGE`',
      '`DISCVAULT_NEXT_POSTGRES_DATA`',
      '`chmod 0600`',
      '`openssl rand -base64 48`',
      '`RP_ORIGINS`',
      '`LEGACY_AUTH_ENABLED`',
      '`DISCVAULT_OIDC_ISSUER`',
      '`DISCVAULT_OIDC_CLIENT_ID`',
      '`DISCVAULT_OIDC_CLIENT_SECRET`',
      '`DISCVAULT_OIDC_PROVIDER_NAME`',
      '`DISCVAULT_OIDC_INSECURE_BACKCHANNEL_ORIGINS`',
    ],
    prerequisites: [item(term('privateRuntimeFile')), item('OpenSSL'), item(term('restartWindow'))],
    channels: {
      stable: [
        item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``),
        item('`.env.example` from `main`'),
        item('mode `0600`', 'stable `JWT_SECRET` and `POSTGRES_PASSWORD`'),
      ],
      beta: [
        item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``),
        item('`.env.example` from `release/v26-beta`'),
        item('mode `0600`', 'stable `JWT_SECRET` and `POSTGRES_PASSWORD`'),
      ],
    },
    steps: [
      step('create', '`/opt/discvault-next/.env`', term('permission600')),
      step('configure', '`DISCVAULT_NEXT_IMAGE`', 'random secrets', '`RP_ORIGINS`'),
      step('choose', term('legacyFqdnRoute'), term('legacyLocalIpRoute')),
      step(
        'choose',
        route('configure/oidc'),
        '`DISCVAULT_OIDC_ISSUER`',
        '`DISCVAULT_OIDC_CLIENT_ID`',
        '`DISCVAULT_OIDC_CLIENT_SECRET`',
        '`DISCVAULT_OIDC_INSECURE_BACKCHANNEL_ORIGINS`',
        term('oidcConfigUnit'),
      ),
      step('verify', '`chmod 0600`', '`docker compose -p discvault_next_deploy config --quiet`'),
      step('start', term('keepSecretsStable'), 'API, worker, and MCP services'),
    ],
    blocks: [
      code('stable', stableEnvironmentSetup),
      code('beta', betaEnvironmentSetup),
      code('both', betaFqdnEnvironment),
      code('both', betaLocalIpEnvironment),
      code('stable', stableValidateAndStart),
      code('beta', betaValidateAndStart),
    ],
    outcomes: [item(term('permission600')), item(term('environmentValidated'))],
    safety: [
      item(term('runtimeSeparation'), '`.env.example`'),
      item(term('keepSecretsStable'), '`JWT_SECRET`', '`POSTGRES_PASSWORD`'),
      item(term('betaEnvDevWarning')),
      item(term('oidcSecretRollback')),
      item(term('restoreRuntimeFile')),
    ],
  },
  'configure/auth-rbac': {
    markers: [
      '`/api/next/auth/status`',
      '`/api/next/auth/rbac`',
      'WebAuthn',
      '`48 h`',
      'Windows Hello',
      'iOS/iPadOS `16+`',
      'Android `9+`',
      'Legacy Authentication',
      'OIDC',
      'Argon2id',
      'TOTP',
    ],
    prerequisites: [
      item(term('ownerAccess')),
      item(route('install/reverse-proxy-passkeys'), 'HTTPS + FQDN'),
      item(term('recoveryMethod')),
    ],
    channels: {
      stable: [
        item(imageChannels.stable.label, `\`${imageChannels.stable.image}\``),
        item('WebAuthn', 'owner / administrator / editor / fan / viewer'),
        item(term('passkeyModel')),
      ],
      beta: [
        item(imageChannels.beta.label, `\`${imageChannels.beta.image}\``),
        item('WebAuthn + optional Legacy Authentication + OIDC'),
        item('temporary passwords', 'forced password change', 'TOTP', 'recovery codes'),
      ],
    },
    steps: [
      step('inspect', term('passkeyModel')),
      step('compare', term('passkeyBenefits'), term('passkeyInviteBoundary')),
      step('verify', term('passkeyWindows')),
      step('verify', term('passkeyApple')),
      step('verify', term('passkeyMobile')),
      step('create', term('passkeyRecovery')),
      step('open', ui('authEnable')),
      step('create', ui('authInvite')),
      step('configure', ui('authRoles')),
      step('configure', term('legacyExistingInstall'), term('legacyUserAdministration')),
      step('compare', route('configure/oidc'), term('oidcPurpose')),
      step('record', term('legacyRecoveryModel'), term('legacyDisableBoundary')),
      step('test', 'second user', 'assigned permission only', 'owner session remains open'),
    ],
    blocks: [
      code(
        'stable',
        `curl --fail http://localhost:6080/api/next/auth/status
curl --fail http://localhost:6080/api/next/auth/rbac`,
      ),
      code(
        'beta',
        `curl --fail http://localhost:6180/api/next/auth/status
curl --fail http://localhost:6180/api/next/auth/rbac`,
      ),
    ],
    outcomes: [
      item(term('authAccepted')),
      item(term('passkeyBenefits')),
      item(term('passkeyInviteBoundary')),
    ],
    safety: [
      item(term('passkeyRecovery')),
      item(term('legacySecurityModel')),
      item(term('legacyRecoveryModel')),
      item(term('legacyDisableBoundary')),
      item(term('oidcAccountSafety')),
      item(term('authRecovery')),
    ],
  },
  'configure/oidc': {
    markers: [
      'OIDC',
      '`/api/next/auth/oidc/callback`',
      '`DISCVAULT_OIDC_ISSUER`',
      '`DISCVAULT_OIDC_CLIENT_ID`',
      '`DISCVAULT_OIDC_CLIENT_SECRET`',
      '`DISCVAULT_OIDC_PROVIDER_NAME`',
      '`DISCVAULT_OIDC_INSECURE_BACKCHANNEL_ORIGINS`',
      'Pocket ID',
      'PKCE',
      'JWKS',
      '`auth.oidc_failed`',
    ],
    prerequisites: [
      item(term('ownerAccess'), term('recoveryMethod')),
      item(route('install/reverse-proxy-passkeys'), term('fqdnSecureContext')),
      item(term('oidcProviderSetup')),
    ],
    notices: [
      {
        heading: term('oidcPrivateBackchannelHeading'),
        label: term('availableBetaLabel'),
        paragraphs: [term('oidcPrivateBackchannelBoundary')],
      },
    ],
    channels: {
      stable: [
        item(imageChannels.stable.label, '`26.10.17+`'),
        item(term('oidcPurpose')),
        item(term('oidcAccountSafety')),
      ],
      beta: [
        item(imageChannels.beta.label, '`26.9.117+`'),
        item(term('oidcPurpose')),
        item(term('oidcAccountSafety')),
      ],
    },
    steps: [
      step(
        'create',
        term('oidcProviderSetup'),
        '`openid profile email`',
        '`https://discvault.example.com/api/next/auth/oidc/callback`',
      ),
      step(
        'configure',
        '`DISCVAULT_OIDC_ISSUER`',
        '`DISCVAULT_OIDC_CLIENT_ID`',
        '`DISCVAULT_OIDC_CLIENT_SECRET`',
        term('oidcConfigUnit'),
      ),
      step('configure', '`DISCVAULT_OIDC_PROVIDER_NAME`', 'optional label', 'default `OIDC`'),
      step(
        'choose',
        '`DISCVAULT_OIDC_INSECURE_BACKCHANNEL_ORIGINS`',
        '`localhost`',
        'private IP literals',
        'Kubernetes Service DNS',
        '`.internal`',
        term('oidcPrivateBackchannelBoundary'),
      ),
      step('start', '`next-api`', '`--force-recreate`'),
      step('test', term('oidcPurpose'), term('oidcAccountSafety')),
      step('inspect', '`auth.oidc_failed`', term('oidcAuditSafety')),
    ],
    blocks: [
      code(
        'both',
        `RP_ORIGINS=https://discvault.example.com
DISCVAULT_OIDC_ISSUER=https://id.example.com
DISCVAULT_OIDC_CLIENT_ID=<client-id>
DISCVAULT_OIDC_CLIENT_SECRET=<client-secret>
DISCVAULT_OIDC_PROVIDER_NAME=Pocket ID
DISCVAULT_OIDC_INSECURE_BACKCHANNEL_ORIGINS=`,
        'text',
      ),
      code(
        'both',
        'DISCVAULT_OIDC_INSECURE_BACKCHANNEL_ORIGINS=http://pocket-id.pocket-id.svc.cluster.local:1411',
        'text',
      ),
      code(
        'both',
        `cd /opt/discvault-next
docker compose -p discvault_next_deploy config --quiet
docker compose -p discvault_next_deploy up -d --force-recreate next-api
curl --fail https://discvault.example.com/api/next/auth/status`,
      ),
    ],
    outcomes: [
      item(term('oidcPurpose')),
      item(term('oidcAccountSafety')),
      item(term('oidcAuditSafety')),
    ],
    safety: [
      item(term('oidcSecretRollback')),
      item(term('oidcPrivateBackchannelBoundary')),
      item(term('oidcAccountSafety')),
    ],
  },
  'configure/plugins-metadata': {
    markers: [
      '`/api/next/plugins/registry`',
      '`/data/plugins`',
      '`dryRun`',
      '`secret app_settings`',
    ],
    prerequisites: [item(term('adminAccess')), item(term('providerCredentials'))],
    channels: releaseChannels(item('DiscVault plugin registry', '`/data/plugins` persistent')),
    steps: [
      step('inspect', '`GET /api/next/plugins/registry`', 'manifest'),
      step('configure', ui('pluginsConfigure'), term('providerCredentials')),
      step('test', ui('pluginsHealth'), ui('pluginsDryRun'), '`dryRun`'),
      step('record', 'provider order', 'health result', 'dry-run sample'),
    ],
    blocks: [
      code(
        'both',
        `curl --fail http://localhost:6080/api/next/plugins/registry
curl --fail http://localhost:6080/api/next/metadata/plugins`,
      ),
    ],
    outcomes: [item(term('pluginAccepted'))],
    safety: [item(term('pluginRecovery'))],
  },
  'pwa/index': {
    markers: ['PWA', 'HTTPS', '`Service Worker`', '`/pwa/offline/`'],
    prerequisites: [item('supported browser'), item('healthy HTTPS DiscVault origin')],
    channels: releaseChannels(item('same DiscVault PWA shell and server-backed data')),
    steps: [
      step('install', route('pwa/install'), 'trusted HTTPS origin'),
      step('open', route('pwa/library-search'), 'library + search + filters'),
      step('test', route('pwa/offline'), '`Service Worker` cache boundary'),
      step('verify', 'same origin', 'passkey login', 'fresh server data after reconnect'),
    ],
    blocks: [
      routes(
        ['pwa/install', 'desktop · iOS/iPadOS · Android'],
        ['pwa/library-search', 'library · search · filters · watchlist'],
        ['pwa/offline', 'Service Worker · cache · reconnect'],
      ),
    ],
    outcomes: [
      item(ui('desktopInstall'), ui('iosPwaInstall'), ui('androidPwaInstall')),
      item(term('cacheBoundary')),
    ],
    safety: [item(term('pwaRemoval'))],
  },
  'pwa/install': {
    markers: ['HTTPS', '`display-mode: standalone`', 'iOS/iPadOS', 'Android'],
    prerequisites: [item('HTTPS or localhost'), item(term('signedInAccount'))],
    channels: releaseChannels(item('PWA', '`display-mode: standalone`', 'exact passkey origin')),
    steps: [
      step('install', ui('desktopInstall'), 'desktop Chromium'),
      step('install', ui('iosPwaInstall'), 'iOS/iPadOS Safari'),
      step('install', ui('androidPwaInstall'), 'Android Chromium'),
      step('verify', 'standalone window', 'same server origin', 'owner login'),
    ],
    blocks: [],
    outcomes: [
      item(ui('desktopInstall')),
      item(ui('iosPwaInstall')),
      item(ui('androidPwaInstall')),
      item(term('signedInAccount'), 'HTTPS'),
    ],
    safety: [item(term('pwaRemoval'))],
  },
  'pwa/library-search': {
    markers: [
      'PWA',
      '`watchlist`',
      '`history`',
      'RBAC',
      'Collectors Mode',
      '`merge_editions_as_title`',
      '`box_set`',
      '`vault`',
      '`collection`',
    ],
    prerequisites: [item(term('signedInAccount')), item('collection permission')],
    channels: releaseChannels(
      item('PWA', 'RBAC', 'account permissions'),
      item(term('collectorsDefaults')),
      item(term('editionMerge')),
    ),
    steps: [
      step('open', ui('librarySearch'), 'known title'),
      step('configure', ui('libraryFilter')),
      step('compare', ui('libraryView'), 'same result count'),
      step('test', ui('titleWatchlist'), 'reload persistence'),
      step('open', ui('collectorSettingsPath')),
      step('configure', term('collectorsDefaults')),
      step('test', term('editionMerge')),
      step('compare', term('boxSetDefinition')),
      step('compare', term('vaultDefinition')),
      step('compare', term('collectionDefinition')),
      step('test', term('collectorVisibility')),
      step('configure', term('libraryScoreFilters')),
      step('inspect', term('customFieldsVisible')),
      step('test', term('tvSeriesFromMovieVault')),
    ],
    blocks: [],
    outcomes: [
      item(ui('librarySearch')),
      item(ui('libraryFilter')),
      item(ui('titleWatchlist')),
      item(term('editionMerge')),
      item(term('boxSetDefinition')),
      item(term('vaultDefinition')),
      item(term('collectionDefinition')),
    ],
    safety: [item(term('collectorVisibility')), item(term('libraryRecovery'))],
  },
  'pwa/offline': {
    markers: ['`Service Worker`', '`CacheStorage`', '`navigator.onLine`', 'HTTPS'],
    prerequisites: [item('installed PWA'), item('one successful online load')],
    channels: releaseChannels(item(term('cacheBoundary'), '`Service Worker`', '`CacheStorage`')),
    steps: [
      step('open', ui('librarySearch'), 'while online'),
      step('test', term('airplaneMode'), '`Service Worker`'),
      step('record', 'available cached screen', 'blocked server-backed action'),
      step('reconnect', 'network', 'reload', 'current server data'),
    ],
    blocks: [],
    outcomes: [item(term('cacheBoundary')), item('`Service Worker`', '`navigator.onLine`')],
    safety: [item(term('cacheBoundary'), 'DiscVault origin')],
  },
  'ios/index': {
    markers: ['SwiftData', 'iOS/iPadOS `17+`', 'App Store', 'TestFlight', 'App Lock'],
    prerequisites: [
      item('iOS/iPadOS `17+`'),
      item(term('appStoreRelease'), term('testFlightBeta')),
      item(term('cameraPermission')),
    ],
    channels: {
      stable: [item(term('appStoreRelease')), item('SwiftData', 'offline-first')],
      beta: [item(term('testFlightBeta')), item('SwiftData', 'offline-first')],
    },
    steps: [
      step('open', ui('iosOnboarding')),
      step('create', ui('iosAdd'), 'one test title'),
      step('configure', ui('appLock')),
      step('test', term('airplaneMode'), term('localPersistence')),
    ],
    blocks: [],
    outcomes: [item(ui('iosOnboarding')), item(term('localPersistence'))],
    safety: [item(term('localLibrary'))],
  },
  'ios/use-sync-limits': {
    markers: ['SwiftData', 'App Store', 'TestFlight', 'App Lock', '`/api/v1`', 'DiscVault'],
    prerequisites: [item('completed onboarding'), item(term('testLibrary'))],
    channels: {
      stable: [
        item(term('appStoreRelease')),
        item('SwiftData', term('localPersistence')),
        item('`/api/v1`', term('syncOutcome')),
      ],
      beta: [
        item(term('testFlightBeta')),
        item('SwiftData', term('localPersistence')),
        item('`/api/v1`', term('syncOutcome')),
      ],
    },
    steps: [
      step('test', ui('librarySearch'), ui('iosAdd'), term('airplaneMode')),
      step('create', term('localLibrary'), term('localPersistence')),
      step('configure', ui('appLock'), ui('serverConnection')),
      step('compare', term('serverConnection'), term('syncOutcome')),
    ],
    blocks: [],
    outcomes: [item(term('localPersistence')), item(term('syncOutcome'))],
    safety: [item(term('syncOutcome'), term('localLibrary'), '`/api/v1`')],
  },
  'android/index': {
    markers: ['Room', 'Android API `26+`', 'CameraX', 'DiscVault'],
    prerequisites: [
      item('Android `8.0+` / API `26+`'),
      item(term('playStoreRelease')),
      item(term('cameraPermission')),
    ],
    channels: {
      stable: [item(term('playStoreRelease')), item('Room', 'offline-first')],
    },
    steps: [
      step('open', ui('iosOnboarding'), 'Android'),
      step('create', ui('iosAdd'), 'one test title'),
      step('test', 'app restart', 'Room persistence'),
      step('test', term('airplaneMode'), term('localPersistence')),
    ],
    blocks: [],
    outcomes: [item(ui('iosOnboarding')), item('Room', term('localPersistence'))],
    safety: [item(term('localLibrary'), term('playStoreRelease'))],
  },
  'android/use-status': {
    markers: ['Room', 'CameraX', 'ML Kit', 'WorkManager'],
    prerequisites: [item(term('testLibrary')), item('network optional')],
    channels: {
      beta: [
        item('Room', term('localPersistence')),
        item('CameraX / ML Kit / WorkManager', term('verifiedBuild')),
      ],
    },
    steps: [
      step('verify', 'Room', term('localLibrary')),
      step('test', term('localPersistence'), term('airplaneMode')),
      step('inspect', 'CameraX / ML Kit', term('verifiedBuild')),
      step('inspect', 'WorkManager', term('verifiedBuild')),
    ],
    blocks: [],
    outcomes: [
      item(term('verifiedBuild'), 'Room CameraX ML Kit WorkManager'),
      item(term('localPersistence')),
    ],
    safety: [item(term('syncOutcome'), term('testLibrary'))],
  },
  'admin/index': {
    markers: ['`docker compose`', '`/api/next/jobs`', '`next-worker`', '`--tail=200`'],
    prerequisites: [
      item(term('ownerAccess')),
      item(term('matchingBackup')),
      item(term('redactedLogs')),
    ],
    channels: releaseChannels(item('same API + worker + MCP + PostgreSQL diagnostics')),
    steps: [
      step('inspect', '`/api/next/health`', 'Compose status'),
      step('inspect', term('redactedLogs'), 'failed job ID'),
      step('verify', 'latest matched backup', 'secret exposure'),
      step('preserve', 'error + timestamp + image digest', 'before retry'),
    ],
    blocks: [
      code(
        'both',
        `${composeCommand} logs --tail=200 next-api next-worker next-mcp postgres
curl --fail http://localhost:6080/api/next/jobs
curl --fail http://localhost:6080/api/next/health`,
      ),
    ],
    outcomes: [item(term('diagnosticEvidence')), item(term('matchingBackup'))],
    safety: [item(term('troubleshootingRecovery'))],
  },
  'integrations/index': {
    markers: ['MCP', 'REST', 'Plex', 'Jellyfin'],
    prerequisites: [item('HTTPS endpoint'), item('personal API key or admin session')],
    channels: releaseChannels(item('MCP, REST, plugin registry, Plex, and Jellyfin in DiscVault')),
    steps: [
      step('choose', route('integrations/mcp-api'), 'personal key'),
      step('choose', route('integrations/plex-jellyfin'), 'provider secret'),
      step('configure', 'least permission', 'HTTPS endpoint'),
      step('revoke', 'test credential after validation'),
    ],
    blocks: [
      routes(
        ['integrations/mcp-api', 'DiscVault · MCP · REST · personal key'],
        ['integrations/plex-jellyfin', 'DiscVault · provider plugin'],
      ),
    ],
    outcomes: [item(term('providerCredentials')), item('HTTPS', 'MCP', 'REST', 'Plex', 'Jellyfin')],
    safety: [item(term('credentialRecovery'))],
  },
  'integrations/mcp-api': {
    markers: ['`streamable-http`', '`/mcp`', '`Authorization`', '`6090`'],
    prerequisites: [
      item('personal API key'),
      item('HTTPS DiscVault origin'),
      item('MCP streamable HTTP client'),
    ],
    channels: releaseChannels(item('`/mcp` on web origin or direct port `6090`', 'REST API')),
    steps: [
      step('create', 'personal user-scoped API key'),
      step('configure', '`streamable-http`', '`https://discvault.example.com/mcp`'),
      step('test', 'tool listing', 'owner-scoped collection'),
      step('revoke', 'test key', 'remove client secret'),
    ],
    blocks: [
      code(
        'both',
        `{
  "mcpServers": {
    "discvault": {
      "transport": "streamable-http",
      "url": "https://discvault.example.com/mcp",
      "headers": { "Authorization": "******" }
    }
  }
}`,
        'json',
      ),
      code('both', `curl --fail https://discvault.example.com/api/next/health`),
    ],
    outcomes: [
      item('DiscVault', '`streamable-http`', '`/mcp`'),
      item(term('providerCredentials'), '`Authorization`'),
    ],
    safety: [item(term('credentialRecovery'))],
  },
  'integrations/plex-jellyfin': {
    markers: ['Plex', 'Jellyfin', '`dryRun`', '`/api/next/digital-items`'],
    prerequisites: [
      item(term('providerCredentials')),
      item('reachable provider URL'),
      item(term('adminAccess')),
    ],
    channels: releaseChannels(item('DiscVault digital-media-source plugins')),
    steps: [
      step('configure', ui('pluginsConfigure'), 'Plex / Jellyfin'),
      step('test', ui('pluginsHealth')),
      step('run', ui('pluginsDryRun'), '`dryRun=true`'),
      step('compare', '`/api/next/digital-items?limit=200`', 'provider library sample'),
      step('configure', term('scheduledLibrarySync')),
    ],
    blocks: [
      code(
        'both',
        `curl --fail http://localhost:6080/api/next/digital-sources
curl --fail 'http://localhost:6080/api/next/digital-items?limit=200'`,
      ),
    ],
    outcomes: [
      item(ui('pluginsHealth')),
      item(ui('pluginsDryRun'), '`dryRun=true`'),
      item('Plex', 'Jellyfin', '`/api/next/digital-items`'),
    ],
    safety: [item(term('pluginRecovery')), item(term('credentialRecovery'))],
  },
  'troubleshooting/index': {
    markers: [
      '`docker compose`',
      '`/api/next/health`',
      '`postgres`',
      '`RP_ID`',
      'OIDC',
      '`auth.oidc_failed`',
    ],
    prerequisites: [
      item(term('selectedChannel')),
      item(term('redactedLogs')),
      item('current image digest'),
    ],
    channels: releaseChannels(item('same service names, port, endpoint, and data stores')),
    steps: [
      step('record', 'channel + image digest + timestamp'),
      step('isolate', ui('diagnosticChain')),
      step('inspect', route('configure/oidc'), '`auth.oidc_failed`'),
      step('inspect', term('redactedLogs'), 'first failing layer'),
      step('preserve', 'PostgreSQL + `/data` + app storage', 'before recovery'),
    ],
    blocks: [
      code(
        'both',
        `${composeCommand} ps
curl --fail http://localhost:6080/api/next/health
${composeCommand} logs --tail=200 next-api next-worker next-mcp postgres`,
      ),
    ],
    outcomes: [item(term('diagnosticEvidence'))],
    safety: [item(term('troubleshootingRecovery'))],
  },
  'reference/index': {
    markers: ['`:latest`', '`:beta`', '`:dev`', '`6080:5000`', '`DISCVAULT_OIDC_ISSUER`'],
    prerequisites: [item(term('selectedChannel'))],
    channels: releaseChannels(
      item('PostgreSQL + `/data`'),
      item('API `6080:5000` + MCP `6090:6090`'),
    ),
    steps: [
      step('inspect', 'running image digest', '`:latest` / `:beta`'),
      step('record', term('engineeringEscapeHatch'), '`:dev`'),
      step('record', 'ports + `/api/next/health` + passkey keys'),
      step('record', route('configure/oidc'), '`DISCVAULT_OIDC_ISSUER`'),
      step('record', 'PostgreSQL + `/data`', 'matched backup method'),
    ],
    blocks: [],
    outcomes: [item(term('selectedChannel'), '`@sha256:`'), item('`:latest`', '`:beta`', '`:dev`')],
    safety: [item(term('referenceReadOnly')), item(term('engineeringEscapeHatch'), '`:dev`')],
  },
};

export const procedureTokens = { term, ui, route };
