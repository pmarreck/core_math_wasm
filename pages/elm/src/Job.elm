module Job exposing (State(..), busy, envelope, finish, result, send)

import Json.Decode as D exposing (Decoder)
import Json.Encode as E


type State a
    = Ready
    | Running Int
    | Done a
    | Failed String
    | Canceled


finish : Int -> Result String a -> State a -> State a
finish id response state =
    case state of
        Running current ->
            if id /= current then
                state

            else
                case response of
                    Ok value ->
                        Done value

                    Err problem ->
                        Failed problem

        _ ->
            state


busy : State a -> Bool
busy state =
    case state of
        Running _ ->
            True

        _ ->
            False


send : String -> Int -> E.Value -> E.Value
send tag id data =
    E.object [ ( "tag", E.string tag ), ( "id", E.int id ), ( "data", data ) ]


envelope : Decoder ( String, Int, D.Value )
envelope =
    D.map3 (\tag id data -> ( tag, id, data ))
        (D.field "tag" D.string)
        (D.field "id" D.int)
        (D.field "data" D.value)


result : Decoder a -> D.Value -> Result String a
result decoder data =
    case D.decodeValue (D.field "error" D.value) data of
        Ok message ->
            case D.decodeValue D.string message of
                Ok reason ->
                    Err reason

                Err _ ->
                    Err "Invalid error response."

        Err _ ->
            D.decodeValue decoder data
                |> Result.mapError (\problem -> "Invalid response. " ++ D.errorToString problem)
