<?php
/* FileCraft pass-through: the page calls api.php/api/..., this forwards it to the FileCraft server and
   streams the answer back (same address as the page, so no mixed-content or cross-site blocks).
   The server address is set in api.local.php on this web server only (never in git), for example:
     <?php return 'http://127.0.0.1:4318';
   With no api.local.php this answers 404, and the page stays in browser mode. */
$cfg = __DIR__ . '/api.local.php';
if (!is_file($cfg)) { http_response_code(404); header('Content-Type: text/plain'); echo 'No FileCraft server is set up here.'; exit; }
$base = rtrim((string) (include $cfg), '/');
$path = isset($_SERVER['PATH_INFO']) ? $_SERVER['PATH_INFO'] : '';
if (strpos($path, '/api/') !== 0 || strpos($path, '..') !== false) { http_response_code(400); echo 'Bad path.'; exit; }
$url = $base . $path . (($_SERVER['QUERY_STRING'] ?? '') !== '' ? '?' . $_SERVER['QUERY_STRING'] : '');
$method = $_SERVER['REQUEST_METHOD'];
$send = [];
foreach (['CONTENT_TYPE' => 'Content-Type', 'HTTP_RANGE' => 'Range', 'HTTP_ACCEPT' => 'Accept'] as $k => $h) {
  if (!empty($_SERVER[$k])) $send[] = $h . ': ' . $_SERVER[$k];
}
$body = in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true) ? file_get_contents('php://input') : null;
if ($body !== null) $send[] = 'Content-Length: ' . strlen($body);
$ctx = stream_context_create(['http' => [
  'method' => $method, 'header' => implode("\r\n", $send), 'content' => $body === null ? '' : $body,
  'ignore_errors' => true, 'timeout' => 600, 'protocol_version' => 1.0,
]]);
$in = @fopen($url, 'rb', false, $ctx);
if (!$in) { http_response_code(502); header('Content-Type: application/json'); echo json_encode(['error' => 'The FileCraft server is not answering. Check the filecraft-server container.']); exit; }
$meta = stream_get_meta_data($in);
foreach ($meta['wrapper_data'] ?? [] as $line) {
  if (preg_match('#^HTTP/\S+\s+(\d{3})#', $line, $m)) { http_response_code((int) $m[1]); continue; }
  if (preg_match('#^(Content-Type|Content-Length|Content-Range|Accept-Ranges|Content-Disposition|Cache-Control|Last-Modified|ETag):#i', $line)) header($line, true);
}
while (ob_get_level()) ob_end_flush();
set_time_limit(0);
while (!feof($in)) { $chunk = fread($in, 262144); if ($chunk === false) break; echo $chunk; flush(); }
fclose($in);
