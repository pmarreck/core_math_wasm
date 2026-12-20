module Tests exposing (suite)

import Console
import Expect
import Job
import Json.Decode as D
import Json.Encode as E
import Plot
import Test exposing (Test, describe, test)


suite : Test
suite =
    describe "The interactive README"
        [ test "cancellation wins over a late success" <|
            \_ -> Job.finish 1 (Ok "late") Job.Canceled |> Expect.equal Job.Canceled
        , test "the older command cannot overwrite a newer one" <|
            \_ -> Job.finish 1 (Ok "late") (Job.Running 2) |> Expect.equal (Job.Running 2)
        , test "a malformed reply to the current request is visible" <|
            \_ -> Job.finish 1 (Err "bad result") (Job.Running 1) |> Expect.equal (Job.Failed "bad result")
        , test "reject missing output even for status zero" <|
            \_ -> D.decodeValue Console.decoder (E.object [ ( "status", E.int 0 ) ]) |> Expect.err
        , test "bad error metadata cannot be ignored" <|
            \_ -> Job.result (D.succeed 5) (E.object [ ( "error", E.bool False ) ]) |> Expect.err
        , test "a direction needs a nonzero vector" <|
            \_ -> Plot.validate (Plot.choose "#atan2") "0" "0" |> Expect.err
        , test "plot arguments must be finite numbers" <|
            \_ -> Plot.validate (Plot.choose "#hypot") "1e900" "4" |> Expect.err
        , test "a custom input goes to the selected kernel" <|
            \_ -> Plot.validate (Plot.choose "#pow") "2.5" "4" |> Expect.equal (Ok ( 2.5, 4 ))
        ]
