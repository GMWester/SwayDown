// Starts Python, and ends it together with whoever started it.
//
// Android runs programs only from the folder with an app's libraries, and Python for Android comes as a
// library. The sign to stop is that the input is closed, which also happens when the app is gone. It is
// passed on like Ctrl+C, so that a download can go on from there later, and two seconds after that for good.
// Whoever ends this program itself, ends Python in the same way.

#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

extern int Py_BytesMain(int count, char **words);

static volatile sig_atomic_t told;

static void wake(int sign) { told = told || sign != SIGCHLD; }

int main(int count, char **words) {
  const int signs[] = {SIGCHLD, SIGINT, SIGTERM, SIGHUP};
  sigset_t watched, ended, before;
  sigemptyset(&watched);
  sigemptyset(&ended);
  sigaddset(&ended, SIGCHLD);
  struct sigaction act = {.sa_handler = wake};
  // Heard only while there is nothing else to do.
  for (int i = 0; i < 4; i++) sigaddset(&watched, signs[i]);
  sigprocmask(SIG_BLOCK, &watched, &before);
  for (int i = 0; i < 4; i++) sigaction(signs[i], &act, 0);

  pid_t program = fork();
  if (program < 0) return 127;
  if (program == 0) {
    // A group of its own, with everything it starts.
    setpgid(0, 0);
    for (int i = 0; i < 4; i++) signal(signs[i], SIG_DFL);
    sigprocmask(SIG_SETMASK, &before, 0);
    // Should Android end the program below without a word, this one hears of it all the same.
    prctl(PR_SET_PDEATHSIG, SIGINT);
    int nothing = open("/dev/null", O_RDONLY | O_CLOEXEC);
    if (nothing >= 0) dup2(nothing, 0);
    return Py_BytesMain(count, words);
  }
  setpgid(program, program);

  int status = 0;
  struct pollfd input = {.fd = 0, .events = POLLIN};
  while (waitpid(program, &status, WNOHANG) == 0) {
    if (ppoll(&input, 1, 0, &before) <= 0 && !told) continue;
    kill(-program, SIGINT);
    struct timespec patience = {.tv_sec = 2};
    sigtimedwait(&ended, 0, &patience);
    kill(-program, SIGKILL);
    waitpid(program, &status, 0);
    break;
  }
  // Nothing it started stays behind.
  kill(-program, SIGKILL);
  return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}
