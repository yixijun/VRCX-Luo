using System;
using System.Text.RegularExpressions;

namespace VRCX
{
    internal sealed class GameLogOwnership
    {
        private static readonly Regex Login = new(
            @"\A\[(?:API|Behaviour|VRCFlowManagerVRC)\] (?:User Authenticated:|Authenticated:) .*?\((usr_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\)\s*\z",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);
        private static readonly Regex PostLogin = new(
            @"\A\[Authentication - [^\]\r\n]{1,80}\] (?:Preforming|Performing) post login checks for .*?\((usr_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\)\s*\z",
            RegexOptions.Compiled | RegexOptions.CultureInvariant);

        internal string Owner { get; private set; } = "";
        private string candidate = "";
        private long candidateLine;
        private DateTime candidateTime;

        internal bool Observe(string message, DateTime time, long line)
        {
            var postLogin = PostLogin.Match(message);
            if (postLogin.Success)
            {
                Owner = "";
                candidate = postLogin.Groups[1].Value;
                candidateLine = line;
                candidateTime = time;
                return true;
            }

            if (message.StartsWith("[Behaviour] Authenticated <", StringComparison.Ordinal) ||
                message.StartsWith("[Behaviour] Authenticated via ", StringComparison.Ordinal))
            {
                var seconds = (time - candidateTime).TotalSeconds;
                // Verbose startup can log hundreds of unrelated lines in the same second.
                // The time limit and authentication boundaries still constrain the candidate.
                Owner = line > candidateLine && seconds >= 0 && seconds <= 30
                    ? candidate : "";
                candidate = "";
                return true;
            }

            if (!TryRead(message, out var owner) &&
                !(message.StartsWith("[Authentication - ", StringComparison.Ordinal) &&
                  (message.Contains("] Initializing authentication", StringComparison.Ordinal) ||
                   message.Contains("] Authentication failed", StringComparison.Ordinal)))) return false;
            Owner = owner;
            candidate = "";
            return true;
        }

        internal void Reset()
        {
            Owner = "";
            candidate = "";
        }

        internal static bool TryRead(string message, out string owner)
        {
            owner = "";
            var match = Login.Match(message);
            if (match.Success)
            {
                owner = match.Groups[1].Value;
                return true;
            }
            // An authentication message without an ID closes the previous
            // attribution window as well. Names alone cannot establish ownership.
            return message.StartsWith("[Behaviour] User Authenticated:", StringComparison.Ordinal) ||
                message.StartsWith("[VRCFlowManagerVRC] User Authenticated:", StringComparison.Ordinal) ||
                message.StartsWith("[API] User Authenticated:", StringComparison.Ordinal) ||
                message.StartsWith("[Behaviour] Authenticated", StringComparison.Ordinal) ||
                message.StartsWith("[Behaviour] User Logged Out", StringComparison.Ordinal) ||
                message.StartsWith("[API] User Logged Out", StringComparison.Ordinal);
        }
    }

    internal sealed record ArchivedGameLog(string Owner, string Source, long Line, string Location, string Payload, string LiveRun);
}
