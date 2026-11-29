import type {IncomingMessage, ServerResponse} from 'node:http'
import type {
  PartialJsonValue,
  TriggerResponse,
  UiResponse,
} from '@devvit/web/shared'
import {Endpoint, EndpointMethod, type ErrorRsp} from '../shared/api.ts'
import {acceptDrop, restartCycle, status, tick} from './sync.ts'

type AnyRsp = UiResponse | TriggerResponse | ErrorRsp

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
      default:
        endpoint satisfies never
        rsp = {error: 'not found', status: 404}
        break
    }
  }

  writeJson<PartialJsonValue>('status' in rsp ? rsp.status : 200, rsp, rspMsg)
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
