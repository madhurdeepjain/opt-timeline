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
  type StatsRsp,
} from '../shared/api.ts'
import {getStats} from './stats.ts'
import {
  acceptDrop,
  homeSubreddit,
  notHome,
  restartCycle,
  status,
  tick,
} from './sync.ts'

type AnyRsp = UiResponse | TriggerResponse | ErrorRsp | StatsRsp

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
      case Endpoint.GetStats:
        rsp = await getStats()
        break
      default:
        endpoint satisfies never
        rsp = {error: 'not found', status: 404}
        break
    }
  }

  writeJson<PartialJsonValue>('status' in rsp ? rsp.status : 200, rsp, rspMsg)
}

/** A moderator adds the dashboard post to the home subreddit (never automatic). */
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
