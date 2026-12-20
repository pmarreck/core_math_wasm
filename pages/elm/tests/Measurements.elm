module Measurements exposing (suite)

import Expect
import Json.Decode as D
import Measure
import Test exposing (Test, describe, test)


suite : Test
suite =
    describe "Worker reports"
        [ test "a mismatched coordinate cannot be presented as a benchmark" <|
            \_ -> D.decodeString (Measure.decoder 128) """{"mismatch":127}""" |> Expect.err
        , test "a successful result needs both checksums" <|
            \_ -> D.decodeString (Measure.decoder 128) """{"mismatch":null,"points":128,"batchCalls":1,"median":{"scalar":2,"worth":1},"passes":{"scalar":4,"worth":8},"setupMs":1,"compileMs":2,"left":34,"right":35}""" |> Expect.err
        , test "the largest cloud spans four frames" <|
            \_ ->
                D.decodeString (Measure.decoder 16384) """{"mismatch":null,"points":16384,"batchCalls":4,"median":{"scalar":400.2,"worth":8.1},"passes":{"scalar":16,"worth":512},"setupMs":1,"compileMs":2,"left":34,"right":34}"""
                    |> Result.map .calls
                    |> Expect.equal (Ok 4)
        ]
