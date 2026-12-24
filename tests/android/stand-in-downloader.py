# Stands in for the downloader where it would ask YouTube. What there is to fetch, the real one fetches.
import glob, json, os, runpy, sys

here = os.path.dirname(os.path.abspath(__file__))
words = sys.argv[1:]

if '--version' in words:
    print('2099.1.1')
elif '-J' in words:
    address = words[-1]
    account = open(words[words.index('--cookies') + 1]).read() if '--cookies' in words else None
    with open(os.path.join(here, 'asked.txt'), 'a') as asked:
        asked.write(json.dumps({'address': address, 'account': account}) + '\n')
    answers = json.load(open(os.path.join(here, 'answers.json')))
    key = 'list' if '--flat-playlist' in words else address.split('v=')[-1]
    answer = answers.get(key, answers['any'])
    if key.startswith('private') and not account:
        sys.exit("ERROR: [youtube] %s: Private video. Sign in if you've been granted access to this video. Use --cookies" % key)
    print(json.dumps(answer if key == 'list' else {**answer, 'id': key, 'webpage_url': address}))
else:
    real = glob.glob(here + '/../../../programs/*/downloader/__main__.py')[0]
    sys.path[0] = os.path.dirname(real)
    sys.argv[0] = real
    runpy.run_path(real, run_name='__main__')
