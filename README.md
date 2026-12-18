# twt_post_del

A single-file userscript that bulk-deletes your own X (Twitter) posts, filtered by date range and post type.

It runs inside x.com in your logged-in browser session. There is no server, no API key and no build step.

> **Deleting posts is permanent.** Nothing this script deletes can be restored. Keep your X data archive as a backup before a large run.

## Features

- **Date range**: delete posts between two dates (both days inclusive, in your local time zone), or leave either end open.
- **Post types**: choose any mix of originals, replies to others, replies to yourself (threads), reposts and quotes.
- **Two data sources**:
  - posts the page loads while you scroll your profile or a search result, and
  - the `tweets.js` file from your official X data archive, which is the only source that covers your full history.
- **Preview first**: nothing is deleted until you have previewed the matching posts and confirmed.
- **Built for long runs**: waits out rate limits, retries on network and server errors, shows an estimated time left, and can resume after a reload.
- **Three languages**: English, Chinese and Japanese, picked automatically.

## Install

### Tampermonkey (recommended)

1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser.
2. Open the Tampermonkey dashboard and create a new script.
3. Replace the editor's contents with the whole of `twt_post_del.user.js` and save.
4. Open or reload x.com. A small `twt_post_del ▸` tab appears in the bottom-right corner; click it to open the panel.

Notes:

- Recent versions of Chrome need user scripts to be allowed for the extension (an "Allow User Scripts" switch on the extension's details page, or Developer mode on older versions). Without it the script does not run.
- Leave `@grant none` as it is. The script must run in the page's own context to read the posts the page loads. Granting any `GM_*` API moves it into a sandbox, and collecting then finds nothing without reporting an error.
- To update, paste the new file over the old script and reload x.com.

### Browser console (one-off use)

Open x.com, open the developer console, paste the whole file and press Enter. The panel opens immediately.

The script is gone after a reload, and posts the page had already loaded before you pasted it are not collected.

## Usage

### Option A: collect from the page

1. Optionally set the date range first. Collection then stops by itself once it has scrolled past the start date.
2. Click **Auto-scroll & collect**. The script opens the Replies tab of your profile, which lists originals, replies and reposts together, and scrolls until there is nothing more to load.
3. Check the post count and date span shown in the panel.
4. Choose the post types, click **Preview**, then **Delete these N** and confirm.

X only serves a limited number of recent posts on a profile timeline (historically about 3,200). To reach older posts without an archive, search for `from:yourname since:2020-01-01 until:2020-07-01`, switch to the Latest tab and click **Auto-scroll & collect** there. On a search page the script collects in place instead of opening your profile. Search results are not guaranteed to be complete and do not include reposts.

### Option B: load your data archive

1. In X, go to Settings → Your account → Download an archive of your data, and request the archive. It usually takes about a day to be ready.
2. Download and unzip it. The file you need is `data/tweets.js`. Large accounts also have `tweets-part1.js`, `tweets-part2.js` and so on.
3. In the panel, use the file picker to select all of those files at once. Do not select `deleted-tweets.js` or other similarly named files.
4. Check the post count and date span, then preview and delete as above.

Posts are deleted by ID, so this works for posts your timeline no longer shows. The archive is a snapshot: posts made after you requested it are not in it.

To delete everything, leave both dates blank and keep every type ticked.

## During a run

- **Rate limits**: when X answers with HTTP 429 the script waits for the reset time X reports (at least 1 minute, at most 16) and then continues with the same post. In one real run this happened after about 200 deletions, so expect long runs to pause repeatedly.
- **Network or server errors**: the same post is retried with a growing delay, for about half an hour in total, before the run stops.
- **Already-deleted posts**: counted separately as "already gone" and do not stop the run.
- **Stopping**: the run stops by itself after 5 failures in a row or when X rejects the request (HTTP 401 or 403). You can also click **Stop** at any time.
- **Resuming**: after a reload or an error stop, the panel offers **Resume unfinished deletion**. The list of deleted IDs is saved in the browser, so reloading the archive skips them too.

For an overnight run, keep the tab open in its own visible window, keep the computer from sleeping, and install the script in Tampermonkey so it is still there after a reload.

## How posts are classified

Each post gets exactly one type, checked in this order:

| Type | Rule |
|---|---|
| Repost | The page data marks it as a repost, or the text starts with `RT @user:` |
| Reply to self (thread) | It replies to your own account |
| Reply to others | It replies to anyone else |
| Quote | The page data marks it as a quote, or the text links to a post |
| Original | None of the above |

Known gaps:

- A post that is both a reply and a quote counts as a reply.
- Archive data has no quote flag, so an archived post that merely links to another post counts as a quote.

## Language

The panel follows the language X is displayed in, then your browser's languages, and falls back to English. Use the dropdown in the panel's title bar to fix a language, or choose Auto to follow again.

To add a language, add one entry to `LANGS` and one table to `I18N` in the script. Missing keys fall back to English.

## Configuration

The `CONFIG` block at the top of the script holds the tunable values:

| Key | Default | Meaning |
|---|---|---|
| `delayMs` | 1200 | Pause between deletions, in milliseconds |
| `maxConsecutiveFailures` | 5 | Failures in a row before the run stops |
| `previewLimit` | 300 | Rows shown in the preview list |
| `scrollIntervalMs` | 1500 | Auto-scroll interval |
| `scrollIdleRounds` | 8 | Rounds without new content before collection ends |
| `retryBaseMs` | 15000 | Wait before the first retry; doubles each time |
| `retryMaxMs` | 300000 | Longest single retry wait |
| `maxRetries` | 10 | Retries per post before the run stops |

`queryId` and `bearer` are X's internal web API parameters. The values in the file are only defaults; see the next section.

## How it works

- **Collecting**: the script listens to the responses of the requests the page itself makes and keeps the posts written by the logged-in account. It sends no requests of its own to collect.
- **Deleting**: it calls the same internal `DeleteTweet` endpoint the X web client uses, with your existing session.
- **API parameters**: the `bearer` value is taken from the page's own requests. The `queryId` is picked up whenever you delete a post by hand, and when a deletion returns HTTP 404 the script looks for the current one in X's script bundle and retries. Learned values are remembered in the browser.
- **Storage**: everything is kept in the browser's local storage for x.com, under keys starting with `twt_post_del.`. Nothing is uploaded anywhere.

## Limitations and risks

- It relies on X's internal, undocumented web API, which can change without notice and break the script.
- Deleting a large number of posts quickly may trigger temporary restrictions on your account. Splitting a large job into date ranges over several days lowers that risk.
- Automating actions on your account may be against X's terms of service. Use it at your own risk.
- It only deletes posts. Likes, direct messages and bookmarks are not touched.
- The lookup of a new `queryId` in X's script bundle has not been confirmed against the live site.

## Troubleshooting

| Symptom | What to do |
|---|---|
| The panel does not appear | Check that the script is enabled in Tampermonkey and that user scripts are allowed in the browser, then reload x.com |
| Auto-scroll collects nothing | Make sure `@grant none` is unchanged and that you are logged in. If you pasted the script into the console, use Tampermonkey instead |
| "Could not open your profile automatically" | Open the Replies tab of your profile yourself and click **Auto-scroll & collect** again |
| Preview warns that the range may be incomplete | Collection has not reached your start date yet; keep collecting, use search, or load the archive |
| Every deletion fails | Delete one post by hand on x.com with the script running so it can learn the current API parameters, then try again |
| "Request rejected" | Your login has probably expired; log in again and resume |

Failed deletions are logged to the browser console with the prefix `[twt_post_del]`.

## License

Released under the [MIT License](LICENSE).
