import type {IncomingMessage, ServerResponse} from 'node:http'
import {context, reddit} from '@devvit/web/server'
import type {
  PartialJsonValue,
  TriggerResponse,
  UiResponse,
} from '@devvit/web/shared'
import {
  Endpoint,
  EndpointMethod,
  type ErrorRsp,
  type InfoRsp,
  type StatsRsp,
} from '../shared/api.ts'
import {
  getInfo,
  onFormInfo,
  onFormThreads,
  onMenuInfo,
  onMenuReadThis,
  onMenuThreads,
} from './mod-tools.ts'
import {getStats} from './stats.ts'
import {
  acceptDrop,
  homeSubreddit,
  notHome,
  restartCycle,
  status,
  tick,
} from './sync.ts'

type AnyRsp = UiResponse | TriggerResponse | ErrorRsp | StatsRsp | InfoRsp

export async function onReq(
  reqMsg: IncomingMessage,
  rspMsg: ServerResponse,
): Promise<void> {
  try {
    await route(reqMsg, rspMsg)
  } catch (err) {
    const msg = `server error; ${err instanceof Error ? err.stack : err}`
    console.error(msg)
    writeJson<ErrorRsp>(500, {error: msg, status: 500}, rspMsg)
  }
}

async function route(
  reqMsg: IncomingMessage,
  rspMsg: ServerResponse,
): Promise<void> {
  const endpoint = reqMsg.url?.slice(1) as Endpoint
  const method = EndpointMethod[endpoint]

  let rsp: AnyRsp
  if (method !== reqMsg.method) {
    rsp = {error: 'not found', status: 404}
  } else {
    switch (endpoint) {
      case Endpoint.OnSyncTick:
        console.log(`[sync] ${await tick()}`)
        rsp = {}
        break
      case Endpoint.OnMenuRunNow:
        rsp = toast(await tick())
        break
      case Endpoint.OnMenuStatus:
        rsp = toast(await status())
        break
      case Endpoint.OnMenuRestart:
        rsp = toast(await restartCycle())
        break
      case Endpoint.OnMenuAcceptDrop:
        rsp = toast(await acceptDrop())
        break
      case Endpoint.OnMenuCreatePost:
        rsp = await createPost()
        break
      case Endpoint.OnMenuThreads:
        rsp = await onMenuThreads()
        break
      case Endpoint.OnMenuReadThis:
        rsp = await onMenuReadThis(
          ((await readJson(reqMsg)) as {targetId?: string}).targetId ?? '',
        )
        break
      case Endpoint.OnMenuInfo:
        rsp = await onMenuInfo()
        break
      case Endpoint.OnFormThreads:
        rsp = await onFormThreads(await readJson(reqMsg))
        break
      case Endpoint.OnFormInfo:
        rsp = await onFormInfo(await readJson(reqMsg))
        break
      case Endpoint.GetStats:
        rsp = await getStats()
        break
      case Endpoint.GetInfo:
        rsp = await getInfo()
        break
      default:
        endpoint satisfies never
        rsp = {error: 'not found', status: 404}
        break
    }
  }

  writeJson<PartialJsonValue>('status' in rsp ? rsp.status : 200, rsp, rspMsg)
}

/** A moderator adds the dashboard post (never automatic), where the app reads. */
async function createPost(): Promise<UiResponse> {
  if (await notHome()) {
    const home = await homeSubreddit()
    return toast(
      `The dashboard post only has data in ${home ? `r/${home}` : 'the home subreddit'}, where the app reads the megathreads.`,
    )
  }
  const post = await reddit.submitCustomPost({
    title: 'How long is OPT / STEM OPT taking right now?',
    entry: 'default',
  })
  return {
    showToast: {
      text: `Dashboard post created in r/${context.subredditName}.`,
      appearance: 'success',
    },
    navigateTo: post.url,
  }
}

/** A request's JSON body (menu items: {location, targetId}; forms: the values). */
async function readJson(req: IncomingMessage): Promise<Record<string, never>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? (JSON.parse(text) as Record<string, never>) : {}
}

function toast(text: string): UiResponse {
  return {showToast: {text: text.slice(0, 1000), appearance: 'neutral'}}
}

function writeJson<T extends PartialJsonValue>(
  status: number,
  json: Readonly<T>,
  rsp: ServerResponse,
): void {
  const body = JSON.stringify(json)
  rsp.writeHead(status, {
    'Content-Length': Buffer.byteLength(body),
    'Content-Type': 'application/json',
  })
  rsp.end(body)
}
